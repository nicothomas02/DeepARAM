// The companion's game state from League's Live Client Data (/liveclientdata/allgamedata), the same fields
// apps/desktop/src-tauri/src/companion.rs (live_game) sends to window.showGame, so E.plan sees the same game.
// Runs in the engine host (QuickJS) until the engine moves to C++ (stage E).
function liveGame(data, t, offer, headliner) {
  const alias = (raw) => (typeof raw === "string" && raw.startsWith("game_character_displayname_") ? raw.slice(27) : "");
  const me = data?.activePlayer?.riotId ?? "";
  const players = Array.isArray(data?.allPlayers) ? data.allPlayers : [];
  const row = players.find((p) => p.riotId === me || p.summonerName === me);
  if (!row) return null;
  const team = row.team ?? "";
  // In inventory slot order (Weapon of Destiny, King Me and Ornn's Masterwork upgrade the first Legendary).
  const itemsOf = (p) => (Array.isArray(p.items) ? p.items : [])
    .filter((i) => typeof i.itemID === "number")
    .map((i) => [typeof i.slot === "number" ? i.slot : 99, i.itemID])
    .sort((a, b) => a[0] - b[0]).map((r) => r[1]);
  const lvl = (p) => (typeof p.level === "number" ? p.level : 0);
  const ap = data.activePlayer ?? {};
  return {
    t,
    champ: alias(row.rawChampionName),
    level: lvl(row),
    kda: ["kills", "deaths", "assists"].map((k) => row.scores?.[k] ?? 0),
    dead: row.isDead === true,
    items: itemsOf(row),
    enemies: players.filter((p) => typeof p.team === "string" && p.team !== team)
      .map((p) => ({ champ: alias(p.rawChampionName), items: itemsOf(p), level: lvl(p) })),
    allies: players.filter((p) => p.team === team && p !== row).map((p) => ({ champ: alias(p.rawChampionName), level: lvl(p) })),
    gold: typeof ap.currentGold === "number" ? ap.currentGold : 0,
    stats: ["critChance", "attackSpeed", "abilityHaste"].map((k) => ap.championStats?.[k] ?? 0),
    skills: ["Q", "W", "E", "R"].map((k) => ap.abilities?.[k]?.abilityLevel ?? 0),
    offer: offer ?? [],
    headliner: headliner ?? null,
    live: null,
  };
}

// What the plan depends on, without the clock, gold and score that change every tick: the overlay re-plans only
// when this changes, or while dead (the shop is open), so a quiet stretch of the game costs one cheap call.
function liveKey(data) {
  const g = liveGame(data, 0, [], null);
  if (!g) return null;
  return JSON.stringify({ ...g, t: undefined, gold: undefined, kda: undefined });
}
