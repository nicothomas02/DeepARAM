// The companion's game state from League's Live Client Data (/liveclientdata/allgamedata), the same fields
// apps/desktop/src-tauri/src/companion.rs (live_game) sends to window.showGame, so E.plan sees the same game.
// Runs in the engine host (QuickJS) until the engine moves to C++ (stage E).
// Each player's champion, steady for the whole game (unusual kits audit 2026-12-05): Live Client Data reports a
// possessing Viego as the champion he took, so a raw read would switch your build (and reset the augment tracker) or
// count an enemy Viego as a second copy of his victim. The name seen on the most game-clock ticks wins; a short
// possession never outvotes the rest of the game. Skill levels stay at their highest seen and don't move while
// possessed (Viego's borrowed abilities, Sylas's stolen R). A clock that runs back past 30 s is a new game.
const __steady = { t: -1, names: new Map(), shared: new Set(), skills: null };
// rawChampionName is "game_character_displayname_<Alias>", but Seraphine's is "Character_Seraphine_Name" (and Aatrox
// had another shape too: both read as no champion in all 29 lobbies they were in, before 2026-12-22). Else the champion
// in rawSkinName ("game_character_skin_displayname_<Alias>_<n>"). Same rule as ingame.rs row_alias.
const rawAlias = (raw) => {
  if (typeof raw !== "string") return "";
  const m = /^game_character_displayname_([A-Za-z0-9]+)$/.exec(raw) || /^Character_([A-Za-z0-9]+)_Name$/.exec(raw);
  return m ? m[1] : "";
};
const champAlias = (raw, p) => {
  const a = rawAlias(raw);
  if (a || !p) return a;
  const skin = p.rawSkinName;
  const m = typeof skin === "string" && /^game_character_skin_displayname_([A-Za-z0-9]+)_\d+$/.exec(skin);
  return m ? m[1] : rawAlias(skin);
};
const playerKey = (p) => String(p?.riotId || p?.summonerName || "");
function steadyTick(data, players) {
  const t = data?.gameData?.gameTime;
  if (typeof t !== "number" || t === __steady.t) return;
  if (t + 30 < __steady.t) { __steady.names = new Map(); __steady.shared = new Set(); __steady.skills = null; }
  __steady.t = t;
  // two players with one Riot ID: each keeps its raw champion (pooled, both showed the alphabetically first all game:
  // Janna twice and no Varus, 5697503502). Same rule as companion.rs Steady.
  const keys = new Set();
  for (const p of players) {
    const key = playerKey(p);
    if (key && keys.has(key)) { __steady.shared.add(key); __steady.names.delete(key); }
    keys.add(key);
  }
  for (const p of players) {
    const key = playerKey(p), name = champAlias(p.rawChampionName, p);
    if (!key || !name || __steady.shared.has(key)) continue;
    const seen = __steady.names.get(key) ?? new Map();
    seen.set(name, (seen.get(name) ?? 0) + 1);
    __steady.names.set(key, seen);
  }
}
function steadyChamp(p) {
  if (__steady.shared.has(playerKey(p))) return champAlias(p.rawChampionName, p);
  const seen = __steady.names.get(playerKey(p));
  let best = champAlias(p.rawChampionName, p), top = 0;
  if (seen) for (const [name, n] of seen) if (n > top) { best = name; top = n; }
  return best;
}
function steadySkills(data, now, possessed) {
  if (typeof data?.gameData?.gameTime !== "number") return now;  // no clock: nothing to carry over
  const last = __steady.skills;
  const out = possessed && last ? last : last ? now.map((v, i) => Math.max(v, last[i] ?? 0)) : now;
  __steady.skills = out;
  return out;
}

function liveGame(data, t, offer, headliner) {
  const alias = (p) => steadyChamp(p);
  const me = data?.activePlayer?.riotId ?? "";
  const players = Array.isArray(data?.allPlayers) ? data.allPlayers : [];
  const row = players.find((p) => p.riotId === me || p.summonerName === me);
  if (!row) return null;
  steadyTick(data, players);
  const team = row.team ?? "";
  // In inventory slot order (Weapon of Destiny, King Me and Ornn's Masterwork upgrade the first Legendary).
  const itemsOf = (p) => (Array.isArray(p.items) ? p.items : [])
    .filter((i) => typeof i.itemID === "number")
    .map((i) => [typeof i.slot === "number" ? i.slot : 99, i.itemID])
    .sort((a, b) => a[0] - b[0]).map((r) => r[1]);
  // the trinket slot (6): Mayhem's Poro-Snax (220013) or a ward, never a build item; the flags leave it out. Kept off
  // the game's JSON (not enumerable), so the engines' input and the re-plan key stay as they were
  const withTrinket = (o, p) => Object.defineProperty(o, "trinket", {
    value: (Array.isArray(p.items) ? p.items : []).find((i) => i.slot === 6)?.itemID ?? null, enumerable: false });
  const lvl = (p) => (typeof p.level === "number" ? p.level : 0);
  const ap = data.activePlayer ?? {};
  return withTrinket({
    t,
    champ: alias(row),
    level: lvl(row),
    kda: ["kills", "deaths", "assists"].map((k) => row.scores?.[k] ?? 0),
    dead: row.isDead === true,
    items: itemsOf(row),
    enemies: players.filter((p) => typeof p.team === "string" && p.team !== team)
      .map((p) => withTrinket({ champ: alias(p), items: itemsOf(p), level: lvl(p) }, p)),
    // allies' items (engine: an ally's anti-heal counts, so you don't double it); ignored by engines before it
    allies: players.filter((p) => p.team === team && p !== row)
      .map((p) => ({ champ: alias(p), items: itemsOf(p), level: lvl(p) })),
    gold: typeof ap.currentGold === "number" ? ap.currentGold : 0,
    // lethality and flat magic pen too: the engine's augmentPen counts what augments add (Tooth Fairy)
    stats: ["critChance", "attackSpeed", "abilityHaste", "physicalLethality", "magicPenetrationFlat"].map((k) => ap.championStats?.[k] ?? 0),
    skills: steadySkills(data, ["Q", "W", "E", "R"].map((k) => ap.abilities?.[k]?.abilityLevel ?? 0), champAlias(row.rawChampionName, row) !== alias(row)),
    offer: offer ?? [],
    headliner: headliner ?? null,
    live: null,
  }, row);
}

// What the plan depends on, without the clock, gold and score that change every tick: the overlay re-plans only
// when this changes, or while dead (the shop is open), so a quiet stretch of the game costs one cheap call.
function liveKey(data) {
  const g = liveGame(data, 0, [], null);
  if (!g) return null;
  return JSON.stringify({ ...g, t: undefined, gold: undefined, kda: undefined });
}

// Situations the test set has not seen, for the test-case miner (DeepARAM-PC tools/replay/mine.py overlay_flags,
// Nico 2026-11-29: catch new cases in game instead of reporting them by hand). Cheap: one comparison of this tick's
// game against the last plan, run only when the overlay re-plans. Each flag counts once per game.
//   prediction_miss/item_not_in_path: you bought a finished item that is neither in the plan's path, among its
//     options (next-item alternatives, situational options, swaps) nor part of one of those.
//   prediction_miss/component_not_in_path: the same for a component or starter (an item that builds into another):
//     kept apart so starters and parts (Guardian's Orb, Tear, Cloth Armor) don't read as build misses (2026-12-07:
//     17 of 29 misses were components).
//   Quest rewards (Wooglet's Witchcap 8002...) are never flagged: the augment grants them.
//   Every flag carries the augments taken so far (the screen readers' picks), so a miss can be checked against them.
//   new_situation/unseen_item: an item (yours or an enemy's) the site's item data does not know.
// read_conflict flags come from the screen readers (HUD icon against the marked pick), not from here.
// Quest rewards are granted by an augment, never bought (build-engine.ts QUEST_REWARDS, build_path.cpp quest_reward):
// Akali 12-07 flagged Wooglet's Witchcap 8002 as off-path because the plan never saw the augment.
const QUEST_REWARD_ITEMS = new Set(Object.values(globalThis.DeepEngine?.QUEST_REWARDS ?? { 2141: 6668, 1361: 3069, 1156: 8002 }));
let __flags;
function flagsReset() { __flags = { items: null, planned: new Set(), plannedPath: [], seen: new Set(), parts: __flags?.parts }; }
flagsReset();
function liveFlags(g, plan, recipes, t, taken) {
  if (!g) return [];
  const augs = Array.isArray(taken) ? taken : [];
  // items that are a part of another item's recipe (components and starters)
  if (recipes && __flags.parts === undefined) {
    __flags.parts = new Set();
    for (const r of Object.values(recipes)) for (const c of r?.[2] ?? []) __flags.parts.add(Number(c) % 10000);
  }
  const out = [];
  // a Mayhem copy of an item (22xxxx, 32xxxx...) is its base item; an id whose base isn't an item stays whole
  // (2026-12-06: Poro-Snax 220013 was flagged every game as an unseen item "13")
  // One id per item whatever form the game or the plan uses: the base id (3042) when the item data knows it under any
  // Mayhem form (3042, 223042, 322530...). Yuumi/Qiyana 12-07: Diadem of Songs 322530 and Muramana 223042 were in the
  // path but flagged unseen as 2530 and 3042. An id whose base isn't an item in any form stays whole (Poro-Snax 220013).
  const forms = (b) => [b, 220000 + b, 320000 + b];
  const rec = (i) => recipes && forms(i).map((c) => recipes[c]).find(Boolean);
  const id = (x) => { const n = Number(x); const b = n >= 10000 ? n % 10000 : n; return !recipes ? b : rec(b) ? b : n; };
  const add = (kind, what, subject, extra) => {
    const key = kind + "|" + what + "|" + subject;
    if (__flags.seen.has(key)) return;
    __flags.seen.add(key);
    out.push({ gameId: null, t, kind, what, champ: g.champ, augments: augs, items: g.items.map(id), ...extra });
  };
  const known = (i) => !recipes || !!rec(i);  // no item data: flag nothing as unseen
  const mine = g.items.map(id);
  if (__flags.items) {
    for (const i of mine) {
      if (__flags.items.includes(i) || i === id(g.trinket ?? -1) || QUEST_REWARD_ITEMS.has(i % 10000)) continue;
      if (!known(i)) add("new_situation", "unseen_item", i, { seen: i });
      else if (__flags.planned.size && !__flags.planned.has(i))
        add("prediction_miss", __flags.parts?.has(i) ? "component_not_in_path" : "item_not_in_path", i, { expected: [...__flags.plannedPath], seen: i });
    }
  }
  for (const e of g.enemies ?? []) for (const x of e.items ?? []) {
    if (x === e.trinket) continue;
    const i = id(x);
    if (!known(i)) add("new_situation", "unseen_item", "enemy:" + i, { seen: i, note: "enemy " + e.champ });
  }
  __flags.items = mine;
  // What the plan expects next time: its path and everything that builds into it.
  if (plan) {
    const path = (plan.path ?? []).map((it) => id((String(it.icon ?? "").match(/(\d+)\.png$/) ?? [])[1] ?? it.id ?? 0));
    const planned = new Set();
    const walk = (i, depth) => {
      if (!i || planned.has(i) || depth > 6) return;
      planned.add(i);
      for (const c of rec(i)?.[2] ?? []) walk(id(c), depth + 1);
    };
    for (const i of path) walk(i, 0);
    // the plan's own options count as planned too: next-item alternatives, situational options and swaps
    const iconId = (it) => id((String(it?.icon ?? "").match(/(\d+)\.png$/) ?? [])[1] ?? it?.id ?? 0);
    for (const it of plan.nextAlts ?? []) walk(iconId(it), 0);
    for (const x of plan.pointers ?? []) walk(iconId(x.item), 0);
    for (const x of plan.swaps ?? []) walk(iconId(x.item), 0);
    for (const tip of plan.tips ?? []) if (tip.item != null) planned.add(id(tip.item));
    __flags.planned = planned;
    __flags.plannedPath = path;
  }
  return out;
}

// The ability to level now, shown in game only when something changed the champion's usual max order (Nico
// 2026-11-30, as the companion's skill cue since 1.26.18): the build style's own order, an augment's order, the
// Archmage route, a split still owed, or Back to Basics (no R). Only while a point is unspent; null otherwise.
// The key itself is the engine's (plan tips, skillUp), so it follows the same data as the site.
function skillCue(plan, g, taken) {
  const tip = (plan?.tips ?? []).find((t) => t.kind === "skill");
  if (!tip || !g) return null;
  const pts = g.skills ?? [];
  if (pts.reduce((a, b) => a + b, 0) >= (g.level ?? 0)) return null;
  const rules = plan.rules ?? [];
  const changed = rules.some((r) => r === "styleSkills" || r === "augmentSkills" || r === "archmageRoute" || r === "statSkills");
  const split = plan.skillSplit;
  const si = split ? ({ Q: 0, W: 1, E: 2 }[split.first] ?? -1) : -1;
  const owed = si >= 0 && (pts[si] ?? 0) < split.points;
  const noR = (taken ?? []).some((id) => id === 1004 || id === 4);
  // statSkills (Aphelios): the stat the key buys ("Lethality"), not the key
  return changed || owed || noR ? String(tip.label ?? tip.text) : null;
}

// One line on why the overlay's build switched (Nico 2026-11-30, the pivot explainer): the engine's own switch and
// its reason (plan.switched: the style and the augments or items behind it), e.g. "AP build: escAPADe". Null while
// the champion's usual build holds. Words only from the engine, no numbers of our own.
function pivotLine(plan) {
  const s = plan?.switched;
  if (!s || !s.style) return null;
  const style = String(s.style);
  const because = String(s.because ?? "").trim();
  const line = (/build|route|loop/i.test(style) ? style : style + " build") + (because ? ": " + because : "");
  return line.length > 60 ? line.slice(0, 59) + "…" : line;
}

// Past 100% crit with no free item slot: the crit item you own to sell first (overlay feed critSell, Nico 2026-12-04:
// "to know which to sell if overcapped"; simulator, research/crit-overcap/crit_sell_order.py), by name. Null otherwise:
// under 100% crit, a slot still free, or fewer than two of the champion's ranked crit items owned. keepLast: items held
// back to the end in this game (critKeepLast).
const SELL_SKIP = new Set([2052, 3340, 3363, 3364, 3330]); // Poro-Snax and trinkets don't take an item slot
function critSellCue(champ, g, keepLast) {
  if (!champ || !g || ((g.stats ?? [])[0] ?? 0) < 0.995) return null;
  const own = (g.items ?? []).map((i) => i % 10000);
  const keep = new Set(keepLast ?? []);
  const ranked = (champ.critSell ?? []).filter((i) => own.includes(i));
  const order = [...ranked.filter((i) => !keep.has(i)), ...ranked.filter((i) => keep.has(i))];
  if (order.length < 2 || own.filter((i) => !SELL_SKIP.has(i)).length < 6) return null;
  const lists = [champ.items, champ.full, champ.later, champ.rest].map((l) => (Array.isArray(l) ? l : []));
  const it = lists.flat().find((x) => typeof x?.id === "number" && x.id % 10000 === order[0]);
  return it?.name ? String(it.name) : null;
}

// Against a high-health team (the engine's own "Vs high health" situation), its proven answers (Lord Dominik's) are
// kept to the end (Nico 2026-12-04: Lord Dominik's first "if giant slayer passive is absolutely necessary"; archive:
// Lord Dominik's buyers +5.4 pts of takedowns vs high-health teams, research/counter-items/hp_counter_test.py; the
// simulator keeps it last against five tanks on every crit champion holding it).
function critKeepLast(o) {
  try {
    if (!o || typeof DeepEngine?.triggers !== "function") return [];
    if (!DeepEngine.triggers(o.kinds, o.fit ?? null, o.game?.enemies ?? [])?.["Vs high health"]) return [];
    const p = (DeepEngine.PROVEN ?? []).find((x) => x.when === "Vs high health");
    return Array.isArray(p?.items) ? p.items : [];
  } catch {
    return [];
  }
}

// The game's own stat sheet (Live Client Data activePlayer.championStats, every field as the game reports it), with
// what it depends on: level, items, augments taken. The overlay logs it when `sig` changes (owner build), so the
// simulator's stats can be checked against the game's at each level, buy and augment.
function statSheet(data, taken) {
  const g = liveGame(data, 0, [], null);
  const stats = data?.activePlayer?.championStats;
  if (!g || !stats || typeof stats !== "object") return null;
  const augments = Array.isArray(taken) ? taken : [];
  return {
    t: data?.gameData?.gameTime ?? null,
    champ: g.champ,
    level: g.level,
    items: g.items,
    augments,
    skills: g.skills,
    stats,
    sig: JSON.stringify([g.level, g.items, augments]),
  };
}
