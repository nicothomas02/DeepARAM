// "Change the simulation" panel: edit the build, the enemies and the fight settings,
// re-run the simulator in a Web Worker (sim-worker.js) and replay the new fight.
(() => {
  "use strict";
  // The true 5v5 (?team=N, the Fight tab's team presets): team.html picks the teams and runs the engine, so this
  // panel (and its own copy of the engine) stays out.
  if (/[?&]team=\d/.test(location.search)) return;
  /** @template {keyof SimPanelElements} K @param {K} id @returns {SimPanelElements[K]} */
  const $ = (id) => /** @type {SimPanelElements[K]} */ (/** @type {unknown} */ (document.getElementById(id)));
  // The replay (replay.js) loads first and sets window.ReplayViewer.
  const RV = () => /** @type {SimReplayViewer} */ (window.ReplayViewer);
  const DUMMY_KEYS = ["fixed_target", "target_hp", "target_armor", "target_mr", "dummy_hp"];
  // The Fight box shows the four settings most people change; the rest sit under "Advanced settings", by topic.
  const BASIC_KEYS = ["level", "enemy_level", "until_death", "enemy_damage_scale"];
  const WHOLE_KEYS = ["level", "enemy_level", "until_death", "on_fire", "random_respawn", "team_size", "fixed_target", "combo_order"];  // integer steps
  // Allowed range of the number fields that have one; a typed value outside it snaps back in.
  /** @type {Record<string, [number, number]>} */
  const RANGES = { level: [1, 18], enemy_level: [1, 18], enemy_damage_scale: [0.1, 5], team_size: [1, 5] };
  const inRange = (/** @type {string} */ key, /** @type {number} */ v) => (RANGES[key] ? Math.min(RANGES[key][1], Math.max(RANGES[key][0], v)) : v);
  /** @type {[string, string[]][]} */
  const ADVANCED = [
    ["Fight length", ["fight_cap", "fight_mean", "fight_sd", "fight_min", "fight_max", "engage_min", "engage_max"]],
    ["Crowd control on you", ["cc_scale", "cc_min", "cc_max"]],
    ["Skillshots and movement", ["dodge_chance", "reaction_time", "aim_lead", "start_distance", "enemy_spread", "retarget_delay", "random_respawn"]],
    ["Your champion", ["r_ready_chance", "combo_order", "on_fire"]],
    ["Training dummy", ["target_hp", "target_armor", "target_mr", "dummy_hp"]],
  ];
  // Short names for the settings; the engine's own description shows under each in small print.
  /** @type {Record<string, string>} */
  const LABELS = {
    level: "Your level", enemy_level: "Enemy level", until_death: "Fight lasts", enemy_damage_scale: "Enemy damage ×",
    team_size: "Number of enemies", fight_cap: "Time limit (s)", fight_mean: "Usual length (s)", fight_sd: "Length spread (s)",
    fight_min: "Shortest usual fight (s)", fight_max: "Longest usual fight (s)", engage_min: "Enemies engage from (s)",
    engage_max: "Enemies engage by (s)", cc_scale: "How often ×", cc_min: "Shortest (s)", cc_max: "Longest (s)",
    dodge_chance: "Enemy dodge chance", reaction_time: "Dodge reaction (s)", aim_lead: "Aim ahead (0-1)",
    start_distance: "Enemy start distance", enemy_spread: "Enemy spread", retarget_delay: "Time to next target (s)",
    r_ready_chance: "Ultimate ready at start", combo_order: "Cast order", target_hp: "Dummy HP",
    target_armor: "Dummy armor", target_mr: "Dummy magic resist", dummy_hp: "Dummy Health share (0-1)", on_fire: "On Fire!",
    random_respawn: "Next enemy",
  };
  // Settings that are a choice rather than a number.
  /** @type {Record<string, [number, string][]>} */
  const CHOICES = {
    until_death: [[1, "Until you fall"], [0, "A usual fight length"]],
    combo_order: [[1, "Recommended combo"], [0, "Strongest first"]],
    on_fire: [[0, "Off"], [1, "On"]],
    random_respawn: [[1, "A new random champion"], [0, "The same champion"]],
  };
  /** @type {[SimPanelStat, string, number][]} */
  const ENEMY_STATS = [
    ["hp", "HP", 1], ["armor", "Armor", 1], ["mr", "MR", 1], ["damage_share", "Dmg share", 0.01],
  ];

  // meta is null until the engine lists its data, and champ and trace until the first replay loads; every use waits for them.
  let meta = /** @type {SimMeta} */ (/** @type {unknown} */ (null));
  let champ = /** @type {SimIndexChampion} */ (/** @type {unknown} */ (null));
  let trace = /** @type {SimPanelTrace} */ (/** @type {unknown} */ (null));
  let busy = false;
  // What the simulator measures and Optimize looks for (MODES in replay.js).
  let mode = "damage";
  // Live patch by default; PBE runs the same model on the test server's numbers (data/pbe).
  let patch = "live";
  const patchArgs = () => (patch === "pbe" ? ["--game-data", "data/pbe"] : []);
  // Realistic fights (the default: players react late, misread and mistime, and never know what comes next)
  // or Simple ones (plain calculation, the engine's rules switch realistic=0). The pick is shared with the
  // 2D/3D replay and the Teamfight page on this device. The switch only shows once the engine lists the
  // "realistic" setting, so an older engine never gets a setting it would refuse.
  const FIGHT_KEY = "deeparam-sim-fight";
  let fight = "realistic";
  try { if (localStorage.getItem(FIGHT_KEY) === "simple") fight = "simple"; } catch (e) { /* storage blocked */ }
  const fightSupported = () => !!meta && meta.settings.some((x) => x.key === "realistic");
  const simple = () => fight === "simple" && fightSupported();
  const fightButtons = () => /** @type {HTMLButtonElement[]} */ ([...document.querySelectorAll("#fightSeg button")]);
  const CONTROLS = /** @type {const} */ (["runBuild", "findBest", "patchSel", "modeSel"]);
  /** @param {boolean} on */
  function lock(on) {
    for (const b of CONTROLS) $(b).disabled = on;
    for (const b of fightButtons()) b.disabled = on;
  }
  function showFight() {
    $("fightPair").hidden = !fightSupported();
    for (const b of fightButtons()) b.setAttribute("aria-checked", String(b.dataset.fight === fight));
  }
  // The PBE patch's best builds (replay-data/pbe/best-builds.json), by champion id in lower case:
  // what the build slots start from on the PBE patch until you simulate something yourself.
  /** @type {Record<string, SimBuild> | null} */
  let pbeBest = null;
  let custom = false;
  /** @type {SimPanelPick[] | null} */
  let picks = null; // five enemies [{id, stats:{hp, armor, mr, damage_share}, items:[], augs:[]}]; the first team_size fight
  /** @type {Record<string, string>} */
  const combos = {};  // champion id -> combo the user typed
  // Mayhem extras on top of the build (data/headliners.json, sent as --extra-augs): the game's headliner
  // (one per match: K/DA and Superfans add a 5th augment, Superfans and K'Sante's sticker raise the level cap,
  // Pentakill empowers abilities, HEARTSTEEL puts members' stickers on augment cards), and stat anvils bought
  // in the shop (750 gold each, one shard picked from each).
  let headliner = "", anyAugs = false;
  /** @type {string[]} */
  const empower = [];
  /** @type {string[]} */
  const stickers = [];
  /** @type {string[]} */
  const anvils = [];
  const MAX_ANVILS = 8;
  /** @type {Map<string, SimMetaEnemy>} */
  const enemyById = new Map();

  // ---------- worker ----------
  /** @type {Worker | null} */
  let worker = null;
  /** @type {Map<number, (r: SimWorkerResult) => void>} */
  const pending = new Map();
  let nextId = 1;
  /** @param {string[]} args @returns {Promise<SimWorkerResult>} */
  function call(args) {
    return new Promise((resolve) => {
      const id = nextId++;
      pending.set(id, resolve);
      // The replay draws less while the engine runs (replay.js simBusy).
      document.documentElement.dataset.simBusy = "1";
      /** @type {Worker} */ (worker).postMessage({ id, args });
    });
  }
  /** @param {string} text @param {string} [kind] */
  function status(text, kind) {
    const el = $("simStatus");
    el.textContent = text;
    el.className = "sim-status" + (kind ? " " + kind : "");
  }
  try {
    worker = new Worker("sim-worker.js?v=" + (window.REPLAY_VERSION || "0"));
    worker.onmessage = (/** @type {MessageEvent<SimWorkerResult>} */ e) => {
      const r = pending.get(e.data.id); pending.delete(e.data.id);
      if (!pending.size) delete document.documentElement.dataset.simBusy;
      if (r) r(e.data);
    };
    worker.onerror = () => status(T("The simulator couldn't start in this browser. The replays above still work."), "err");
    window.I18N.ready.then(loadMeta).then((ok) => { if (ok) status(T("Change anything below, then simulate. Changed values are marked with a dot.")); });
  } catch (e) {
    status(T("The simulator needs Web Workers, which this browser blocks."), "err");
  }

  // Champions, items, augments and settings for the chosen patch.
  function loadMeta() {
    lock(true);
    const best = patch === "pbe" && !pbeBest
      ? fetch("replay-data/pbe/best-builds.json?v=" + (window.REPLAY_VERSION || "0")).then((r) => (r.ok ? r.json() : null))
        .then((/** @type {{champions: {champion: string, build: SimBuild}[]} | null} */ d) => {
          pbeBest = {};
          for (const c of (d && d.champions) || []) pbeBest[c.champion.toLowerCase()] = c.build;
        }).catch(() => {})
      : Promise.resolve();
    return Promise.all([call(["--list", "--json", ...patchArgs()]), best]).then(([r]) => {
      if (!r.ok) { status(T("The simulator couldn't load its data:") + " " + r.stderr, "err"); return false; }
      meta = JSON.parse(r.stdout);
      // Official names in the page's language.
      for (const i of meta.items) { i.en = i.name; i.name = NAME("items", i.id, i.name); }
      for (const a of meta.augments) { a.en = a.name; a.name = NAME("augments", a.id, a.name); }
      for (const c of meta.champions) c.name = NAME("champions", c.id, c.name);
      for (const e of meta.enemies) e.name = NAME("champions", e.id, e.name);
      enemyById.clear();
      for (const e of meta.enemies) enemyById.set(e.id.toLowerCase(), e);
      buildFightForm();
      lock(false);
      showFight();
      if (champ) { setTitle(); fillFromTrace(); }
      runLinked();
      simpleDefault();
      return true;
    });
  }
  $("patchSel").addEventListener("change", () => {
    patch = $("patchSel").value;
    loadMeta().then((ok) => {
      if (!ok) return;
      status(patch === "pbe"
        ? T("PBE patch: simulations now use the test server's numbers. The replay above changes when you simulate.")
        : T("Live patch: simulations use the current patch's numbers again."));
    });
  });

  for (const b of fightButtons())
    b.addEventListener("click", () => {
      if (busy || b.dataset.fight === fight) return;
      fight = /** @type {string} */ (b.dataset.fight);
      try { localStorage.setItem(FIGHT_KEY, fight); } catch (e) { /* the pick lasts until the page closes */ }
      showFight();
      if (meta && champ) run(true);  // the build in the slots, fought the new way
    });
  // In Simple, a ready-made replay (always a Realistic fight) is simulated again as a Simple one.
  function simpleDefault() {
    if (simple() && champ && !custom && !busy) run(true);
  }

  $("modeSel").addEventListener("change", () => {
    mode = $("modeSel").value;
    RV().setMode(mode);
    const label = RV().modes[mode].label;
    status(mode === "damage"
      ? T("Optimizing for damage: Optimize looks for the build with the most damage per second.")
      : T("Optimizing for {mode}: Simulate shows it per fight, and Optimize looks for the build with the most per fight.", { mode: label }));
  });

  window.onReplayLoad = (c, tr, isCustom) => {
    const changedChamp = !champ || champ.id !== c.id;
    if (changedChamp) offerKitchen(null);
    champ = c; trace = tr; custom = isCustom;
    setTitle();
    if (meta && (changedChamp || !isCustom)) fillFromTrace();
    runLinked();
    if (meta) simpleDefault();
  };
  function setTitle() {
    $("buildTitle").textContent = (custom
      ? (trace.patch === "pbe" ? T("Your simulated setup (PBE patch)") : T("Your simulated setup"))
      : (pbeBuild() ? T("Simulated best build (PBE patch)") : T("Simulated best build")))
      + (custom && trace.simple ? " · " + T("Perfect-play fight") : "");
  }
  // The PBE best build for this champion when the PBE patch is chosen and nothing custom is shown.
  function pbeBuild() {
    return patch === "pbe" && !custom && pbeBest && pbeBest[champ.id.toLowerCase()];
  }
  // The enemy a shared build is simulated against, the same for every champion so a link always gives the
  // same fight: Ashe (the most picked enemy) with her most popular build, and Teemo for Ashe herself.
  const SURVIVAL = { enemy: "Ashe", fallback: "Teemo" };
  const survivalEnemy = (/** @type {string} */ id) => (id.toLowerCase() === SURVIVAL.enemy.toLowerCase() ? SURVIVAL.fallback : SURVIVAL.enemy);
  // A shared build link (#Jinx&items=…&augs=…) loads that build into the slots and simulates it, once,
  // against that enemy.
  function runLinked() {
    const l = window.linkedBuild;
    if (!l || !meta || !champ || champ.id.toLowerCase() !== l.champion) return;
    window.linkedBuild = null;
    trace = { build: { items: l.items.map((key) => ({ key })), augments: l.augs.map((key) => ({ key })) }, fight: trace.fight };
    custom = true;
    fillFromTrace();
    const foe = survivalEnemy(champ.id);
    picks = [withBuild({ id: foe, stats: {} }), .../** @type {SimPanelPick[]} */ (picks).filter((p) => p.id !== foe)].slice(0, 5);  // fillFromTrace just set them
    $("emodePick").checked = true;
    renderEnemies();
    run(true);
  }

  // ---------- build ----------
  /** @param {{key: string, name: string, rarity?: string}[]} options @param {string | undefined} value @param {string} label */
  function select(options, value, label) {
    const s = document.createElement("select");
    s.setAttribute("aria-label", label);
    s.add(new Option(T("(empty)"), ""));
    for (const o of options) s.add(new Option(o.name + (o.rarity ? " · " + rarityName(o.rarity) : ""), o.key));
    s.value = value || "";
    return s;
  }
  /** @param {string} r */
  function rarityName(r) { return T(/** @type {Record<string, string>} */ ({ S: "Silver", G: "Gold", P: "Prismatic" })[r] || r.charAt(0).toUpperCase() + r.slice(1)); }
  // The augments a champion can be offered, sorted by name; ones the simulator can't model yet are marked.
  // Only the champion's Mayhem pool unless "Include augments outside its pool" is ticked (any = true); those
  // outside it are marked. Headliner pieces and stat shards never show here: they have their own rows.
  /** @param {string} id @param {string[] | undefined} keep @param {boolean} any @returns {SimMetaEffect[]} */
  function augmentsFor(id, keep, any) {
    const c = meta.champions.find((x) => x.id.toLowerCase() === String(id).toLowerCase());
    const pool = new Set((c && c.augments) || []);
    const kept = new Set(keep || []);
    return meta.augments.filter((a) => !a.headliner && (!c || any || pool.has(a.key) || kept.has(a.key)))
      .map((a) => {
        let name = a.name;
        if (c && !pool.has(a.key)) name += " " + T("(not in its pool)");
        if (a.modeled === false) name += " " + T("(no effect yet)");
        return name === a.name ? a : { ...a, name };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  const headlinerOf = (/** @type {string} */ key) => (meta.headliners || []).find((h) => h.key === key) || null;
  const augmentSlots = () => (headlinerOf(headliner) || { augment_slots: 4 }).augment_slots;
  // Highest level the headliner allows (Superfans 21); K'Sante's sticker adds its level when the fight runs.
  const levelCap = () => (headlinerOf(headliner) || { level_cap: 18 }).level_cap;
  /** @type {Record<string, string>} */
  const SLOT_OF = { heavy: "Q", power: "W", thrash: "E", doom: "R" };
  const extrasOf = (/** @type {string} */ tag) => meta.augments.filter((a) => a.headliner === tag)
    .map((a) => ({ ...a, rarity: "", name: SLOT_OF[a.key] ? `${a.name} (${SLOT_OF[a.key]})` : a.name }));
  // The extras that go with this fight, in --extra-augs order.
  function extraAugs() {
    const out = [];
    if (headliner === "pentakill") out.push(...empower.filter(Boolean));
    if (headliner === "heartsteel") out.push(...stickers.filter(Boolean));
    out.push(...anvils.filter(Boolean));
    return out;
  }
  function fillFromTrace() {
    const box = $("buildBox");
    box.querySelectorAll(".slot-row, .sub").forEach((n) => n.remove());
    const boots = meta.items.filter((i) => i.slot === "boots").sort((a, b) => a.name.localeCompare(b.name));
    const legs = meta.items.filter((i) => i.slot !== "boots").sort((a, b) => a.name.localeCompare(b.name));
    const pbe = pbeBuild();
    const build = pbe ? { items: pbe.items.map((key) => ({ key })), augments: pbe.augments.map((key) => ({ key })) } : trace.build;
    const items = build.items.map((i) => i.key);
    const bootKey = items.find((k) => boots.some((b) => b.key === k)) || "";
    const legKeys = items.filter((k) => k !== bootKey);
    const row = (/** @type {string} */ label, /** @type {HTMLElement} */ el) => {
      const r = document.createElement("div"); r.className = "slot-row";
      const l = document.createElement("span"); l.textContent = label;
      r.append(l, el); box.append(r);
    };
    /** @template {HTMLElement} E @param {E} el @param {string} k @returns {E} */
    const kind = (el, k) => { el.dataset.kind = k; return el; };
    // The champion page's card build (the site's shared build engine), when the site serves it.
    const rec = document.createElement("div"); rec.className = "slot-row rec-row";
    const recBtn = document.createElement("button"); recBtn.type = "button"; recBtn.className = "linkish";
    recBtn.textContent = T("Load the recommended build");
    recBtn.addEventListener("click", loadRecommended);
    rec.append(document.createElement("span"), recBtn); box.append(rec);
    row("B", kind(select(boots, bootKey, T("Boots")), "item"));
    for (let i = 0; i < 5; i++) row(String(i + 1), kind(select(legs, legKeys[i], T("Item {n}", { n: i + 1 })), "item"));
    const sub = document.createElement("div"); sub.className = "sub"; sub.textContent = T("Augments"); box.append(sub);
    const augKeys = build.augments.map((a) => a.key);
    const augs = augmentsFor(champ.id, augKeys, anyAugs);
    for (let i = 0; i < augmentSlots(); i++) row(String(i + 1), kind(select(augs, augKeys[i], T("Augment {n}", { n: i + 1 })), "aug"));
    // Only augments the champion can be offered, unless ticked (Nico 2026-11-24).
    const any = document.createElement("label"); any.className = "slot-row check-row";
    const anyBox = document.createElement("input"); anyBox.type = "checkbox"; anyBox.checked = anyAugs; anyBox.id = "anyAugs";
    const anyText = document.createElement("span"); anyText.textContent = T("Include augments outside this champion's pool");
    any.append(anyBox, anyText); box.append(any);
    anyBox.addEventListener("change", () => { anyAugs = anyBox.checked; keepBuild(); });
    renderExtras(box, row);
    renderCombo();

    if (!picks) {
      picks = trace.fight.team.slice(0, 5).map((id) => withBuild({ id, stats: {} }));
      const byWeight = meta.enemies.slice().sort((a, b) => b.weight - a.weight);
      for (const e of byWeight) {
        if (picks.length >= 5) break;
        if (!picks.some((p) => p.id === e.id) && e.id.toLowerCase() !== champ.id.toLowerCase())
          picks.push(withBuild({ id: e.id, stats: {} }));
      }
    }
    // A champion never fights itself in Mayhem.
    for (const p of picks)
      if (p.id.toLowerCase() === champ.id.toLowerCase())
        p.id = /** @type {SimMetaEnemy} */ (meta.enemies.find((e) => !/** @type {SimPanelPick[]} */ (picks).some((q) => q.id === e.id) && e.id.toLowerCase() !== champ.id.toLowerCase())).id;
    renderEnemies();
  }
  function defaultCombo() {
    const c = meta.champions.find((x) => x.id === champ.id);
    return (c && c.combo) || "";
  }
  function chosenBuild() {
    const vals = (/** @type {string} */ k) => [.../** @type {NodeListOf<HTMLSelectElement>} */ ($("buildBox").querySelectorAll(`select[data-kind="${k}"]`))].map((s) => s.value).filter(Boolean);
    return { items: vals("item"), augs: vals("aug") };
  }
  // Redraws the build rows (after the headliner or the pool switch changes) keeping what's picked.
  function keepBuild() {
    if (!meta || !champ || !trace) return;
    const b = chosenBuild();
    trace = { ...trace, build: { items: b.items.map((key) => ({ key })), augments: b.augs.map((key) => ({ key })) } };
    custom = true;
    fillFromTrace();
  }
  // The champion page's recommended build (/data/sim-builds.json, the shared build engine): items and augments the
  // simulator models go into the slots and are simulated. Only on the site itself.
  /** @type {Promise<SimRecBuilds | null> | null} */
  let recBuilds = null;
  async function loadRecommended() {
    if (!recBuilds) recBuilds = fetch("/data/sim-builds.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const all = await recBuilds;
    const b = all && all.champions && all.champions[champ.id.toLowerCase()];
    if (!b) { recBuilds = null; status(T("The recommended build isn't available here.")); return; }
    // Mayhem sells some items under their own ids (Hubris 126697, Rite of Ruin 123430): a base id on the card finds
    // that copy (any id from 100000 maps to id % 10000), after an exact match.
    const base = (/** @type {number} */ id) => (id >= 100000 ? id % 10000 : id);
    /** @param {SimMetaEffect[]} list @param {number[]} ids */
    const byId = (list, ids, mayhemCopies = false) =>
      /** @type {SimMetaEffect[]} */ (ids.map((id) => list.find((x) => x.id === id && !x.headliner) ||
        (mayhemCopies ? list.find((x) => base(x.id) === base(id) && !x.headliner) : undefined))
        .filter(Boolean)).map((x) => x.key);
    const boots = new Set(meta.items.filter((i) => i.slot === "boots").map((i) => i.key));
    let items = byId(meta.items, b.items, true);
    const boot = items.find((k) => boots.has(k));
    items = [...(boot ? [boot] : []), ...items.filter((k) => !boots.has(k)).slice(0, 5)];
    const augs = byId(meta.augments, b.augments).slice(0, augmentSlots());
    if (!items.length) { status(T("The recommended build isn't available here.")); return; }
    trace = { ...trace, build: { items: items.map((key) => ({ key })), augments: augs.map((key) => ({ key })) } };
    custom = true;
    fillFromTrace();
    run(true);
  }
  // Headliner, its pieces (Pentakill empowerments, HEARTSTEEL stickers) and stat anvils, under the augments.
  /** @param {HTMLElement} box @param {(label: string, el: HTMLElement) => void} row */
  function renderExtras(box, row) {
    const sub = document.createElement("div"); sub.className = "sub"; sub.textContent = T("Mayhem extras"); box.append(sub);
    const hl = document.createElement("select"); hl.setAttribute("aria-label", T("Headliner"));
    hl.add(new Option(T("No headliner"), ""));
    /** @type {Record<string, string>} */
    const HL_NOTE = {
      kda: T("K/DA: a 5th augment"), superfans: T("Superfans: a 5th augment and level cap 21"),
      pentakill: T("Pentakill: two empowered abilities"), heartsteel: T("HEARTSTEEL: stickers on augment cards"),
    };
    for (const h of meta.headliners || []) hl.add(new Option(HL_NOTE[h.key] || h.name, h.key));
    hl.value = headliner;
    hl.addEventListener("change", () => {
      headliner = hl.value;
      // Levels above the new cap come back down to it.
      RANGES.level[1] = RANGES.enemy_level[1] = levelCap();
      for (const k of ["level", "enemy_level"]) if (fieldValues[k] > levelCap()) fieldValues[k] = levelCap();
      buildFightForm();
      keepBuild();
    });
    row("H", hl);
    /** @param {string} tag @param {string[]} list @param {number} count @param {(i: number) => string} label */
    const pieceRows = (tag, list, count, label) => {
      const opts = extrasOf(tag);
      for (let i = 0; i < count; i++) {
        const s = select(opts, list[i], label(i));
        s.addEventListener("change", () => { list[i] = s.value; });
        row("+", s);
      }
    };
    const h = headlinerOf(headliner);
    if (h && h.empowerments) pieceRows("pentakill", empower, h.empowerments, (i) => T("Pentakill empowerment {n}", { n: i + 1 }));
    if (h && h.stickers) pieceRows("heartsteel", stickers, h.stickers, (i) => T("Sticker {n}", { n: i + 1 }));
    // Stat anvils bought in the shop: one row per anvil, plus an empty one to add the next.
    const shards = extrasOf("anvil");
    const shown = Math.min(MAX_ANVILS, anvils.filter(Boolean).length + 1);
    anvils.splice(0, anvils.length, ...anvils.filter(Boolean));
    for (let i = 0; i < shown; i++) {
      const s = select(shards, anvils[i], T("Stat anvil {n}", { n: i + 1 }));
      s.options[0].text = i === anvils.length ? T("(add a stat anvil)") : T("(empty)");
      s.addEventListener("change", () => { anvils[i] = s.value; keepBuild(); });
      row("A", s);
    }
  }

  // ---------- enemies ----------
  // The Enemies box holds how many enemies fight and how they're chosen; each chosen enemy's
  // champion, stats, items and augments sit under Advanced settings.
  function enemyMode() { return /** @type {HTMLInputElement} */ (document.querySelector('input[name="emode"]:checked')).value; }
  for (const r of document.querySelectorAll('input[name="emode"]')) r.addEventListener("change", renderEnemies);
  const teamSize = () => {
    const s = meta && meta.settings.find((x) => x.key === "team_size");
    const v = fieldValues.team_size !== undefined ? fieldValues.team_size : s ? s.default : 1;
    return Math.max(1, Math.min(5, Math.round(v) || 1));
  };
  function renderEnemies() {
    const box = $("enemyDetail");
    box.textContent = "";
    if (!meta) return;
    const size = meta.settings.find((s) => s.key === "team_size");
    if (size) {
      const f = field(size, false);
      /** @type {HTMLInputElement} */ (f.querySelector("input")).addEventListener("change", renderEnemies);
      box.append(f);
    }
    const mode = enemyMode();
    const n = teamSize();
    const p = document.createElement("p"); p.className = "note";
    if (mode === "pool")
      p.textContent = (n === 1
        ? T("Each fight draws one enemy weighted by how often they're picked in Mayhem, with their HP, resists and damage.")
        : T("Each fight draws {n} enemies weighted by how often they're picked in Mayhem, with their HP, resists and damage.", { n })) + " " +
        T("To fight a particular champion or change its stats, items or augments, open Advanced settings.");
    else if (mode === "pick")
      p.textContent = n === 1 ? T("Every fight is against the enemy set under Advanced settings.")
        : T("Every fight is against the {n} enemies set under Advanced settings.", { n });
    else p.id = "dummyNote";
    box.append(p);
    if (mode === "dummy") dummyNote();
    renderEnemyCards();
  }
  // What the dummies are: the average enemy unless changed under Advanced settings.
  function dummyNote() {
    const p = $("dummyNote");
    if (!p || !meta) return;
    const val = (/** @type {string} */ k) => {
      const s = meta.settings.find((x) => x.key === k);
      return Math.round(fieldValues[k] !== undefined ? fieldValues[k] : s ? s.default : 0).toLocaleString();
    };
    const changed = ["target_hp", "target_armor", "target_mr"].some((k) => fieldValues[k] !== undefined);
    const n = teamSize();
    const v = { n, hp: val("target_hp"), armor: val("target_armor"), mr: val("target_mr") };
    p.textContent = (n === 1
      ? (changed ? T("One dummy with {hp} HP, {armor} armor and {mr} magic resist.", v) : T("One dummy with {hp} HP, {armor} armor and {mr} magic resist, the average enemy's.", v))
      : (changed ? T("{n} dummies with {hp} HP, {armor} armor and {mr} magic resist.", v) : T("{n} dummies with {hp} HP, {armor} armor and {mr} magic resist, the average enemy's.", v))) +
      " " + T("Like the game's practice dummy, they stand still, never die and never hit back or crowd control you, and each fight lasts {s} s.", { s: val("fight_mean") }) + " ";
    const b = document.createElement("button"); b.type = "button"; b.className = "linkish"; b.textContent = T("Change dummy stats");
    b.addEventListener("click", () => {
      openAdvanced();
      const f = $("set_target_hp");
      if (f) { f.scrollIntoView({ block: "center", behavior: "smooth" }); f.focus({ preventScroll: true }); }
    });
    p.append(b);
  }
  // Each enemy starts with its own most popular items and augments.
  /** @param {string} id @returns {{items: string[], augs: string[]}} */
  function defaultBuild(id) {
    const e = enemyById.get(String(id).toLowerCase());
    return { items: ((e && e.items) || []).slice(), augs: ((e && e.augments) || []).slice() };
  }
  /** @param {{id: string, stats: SimPanelPick["stats"]}} pick @returns {SimPanelPick} */
  function withBuild(pick) { return Object.assign(pick, defaultBuild(pick.id)); }
  const sameList = (/** @type {string[]} */ a, /** @type {string[]} */ b) => a.length === b.length && a.every((x, i) => x === b[i]);
  /** @param {SimPanelPick} pick */
  function changedBuild(pick) {
    const d = defaultBuild(pick.id);
    return { items: !sameList(pick.items, d.items), augs: !sameList(pick.augs, d.augs) };
  }
  /** @param {SimPanelPick} pick */
  function changedPick(pick) {
    const c = changedBuild(pick);
    return Object.keys(pick.stats).length > 0 || c.items || c.augs;
  }
  // Editing a chosen enemy means you want to fight it.
  function useChosen() {
    if (enemyMode() === "pick") return;
    $("emodePick").checked = true;
    renderEnemies();
  }
  function renderEnemyCards() {
    const grid = $("advGrid");
    let fs = $("enemyCards");
    if (!fs) {
      fs = document.createElement("fieldset"); fs.id = "enemyCards"; fs.className = "wide";
      grid.prepend(fs);
    }
    fs.textContent = "";
    const lg = document.createElement("legend"); lg.textContent = T("Chosen enemies"); fs.append(lg);
    if (!meta || !champ || !picks) return;
    const intro = document.createElement("p"); intro.className = "note";
    intro.textContent = T("Used when Enemies is set to Chosen; changing one switches to it. Each enemy starts with its most popular items and augments; its Health, Armor and Magic Resist come from its level and build. Dmg share sets how hard the enemy hits.");
    fs.append(intro);
    const pool = meta.enemies.filter((e) => e.id.toLowerCase() !== champ.id.toLowerCase())
      .sort((a, b) => a.name.localeCompare(b.name));
    const items = meta.items.slice().sort((a, b) => a.name.localeCompare(b.name));
    const cards = document.createElement("div"); cards.className = "enemy-cards";
    picks.slice(0, teamSize()).forEach((pick, idx) => {
      const card = document.createElement("div"); card.className = "enemy";
      const mark = () => { card.classList.toggle("changed", changedPick(pick)); countAdvanced(); };
      const s = document.createElement("select"); s.setAttribute("aria-label", T("Enemy {n}", { n: idx + 1 }));
      for (const e of pool) s.add(new Option(e.name, e.id));
      s.value = pick.id;
      s.addEventListener("change", () => { pick.id = s.value; pick.stats = {}; withBuild(pick); useChosen(); renderEnemyCards(); });
      const stats = document.createElement("div"); stats.className = "enemy-stats";
      // An enemy missing from the pool has no stats: each reads as undefined, so nothing counts as changed.
      const base = /** @type {Record<SimPanelStat, number>} */ (enemyById.get(pick.id.toLowerCase()) || {});
      for (const [key, label, step] of ENEMY_STATS) {
        const l = document.createElement("label");
        l.append(T(label));
        const inp = document.createElement("input");
        inp.type = "number"; inp.step = String(step); inp.min = "0";
        inp.value = String(pick.stats[key] !== undefined ? pick.stats[key] : base[key]);
        const markInput = () => inp.classList.toggle("changed", Math.abs(parseFloat(inp.value) - base[key]) > 1e-9);
        inp.addEventListener("input", () => {
          const v = parseFloat(inp.value);
          if (Number.isFinite(v) && Math.abs(v - base[key]) > 1e-9) pick.stats[key] = v; else delete pick.stats[key];
          markInput(); mark(); useChosen();
        });
        markInput();
        l.append(inp); stats.append(l);
      }
      /** @param {string} label @param {{key: string, name: string, rarity?: string}[]} list @param {string[]} chosen @param {number} count */
      const gear = (label, list, chosen, count) => {
        const wrap = document.createElement("div"); wrap.className = "enemy-gear";
        const h = document.createElement("span"); h.textContent = T(label); wrap.append(h);
        for (let i = 0; i < count; i++) {
          const g = select(list, chosen[i], `${T("Enemy {n}", { n: idx + 1 })} · ${T(label)} ${i + 1}`);
          g.addEventListener("change", () => {
            const vals = [...wrap.querySelectorAll("select")].map((x) => x.value).filter(Boolean);
            chosen.length = 0; chosen.push(...vals);
            mark(); useChosen();
          });
          wrap.append(g);
        }
        return wrap;
      };
      card.append(s, stats, gear("Items", items, pick.items, 6), gear("Augments", augmentsFor(pick.id, pick.augs, anyAugs), pick.augs, 4));
      cards.append(card);
      mark();
    });
    fs.append(cards);
  }

  // ---------- fight settings ----------
  /** @type {Record<string, number>} */
  const fieldValues = {};
  /** @param {SimMetaSetting} s */
  function field(s, hint = true) {
    const wrap = document.createElement("div"); wrap.className = "field";
    const id = "set_" + s.key;
    const l = document.createElement("label"); l.htmlFor = id;
    const en = s.description.charAt(0).toUpperCase() + s.description.slice(1);
    const words = T(en);
    l.textContent = LABELS[s.key] ? T(LABELS[s.key]) : words;
    if (LABELS[s.key]) {
      l.title = words;
      // The description under the name, unless it only repeats it.
      if (hint && !en.toLowerCase().startsWith(LABELS[s.key].toLowerCase())) {
        const sm = document.createElement("small"); sm.textContent = words; l.append(sm);
      }
    }
    /** @type {HTMLSelectElement | HTMLInputElement} */
    let inp;
    if (CHOICES[s.key]) {
      inp = document.createElement("select"); wrap.classList.add("has-select");  // :has(select) is too new for some browsers
      for (const [v, name] of CHOICES[s.key]) inp.add(new Option(T(name), String(v)));
    } else {
      inp = document.createElement("input");
      inp.type = "number";
      inp.step = String(WHOLE_KEYS.includes(s.key) ? 1 : Math.abs(s.default) <= 1 ? 0.05 : s.default >= 100 ? 10 : 1);
      if (RANGES[s.key]) [inp.min, inp.max] = RANGES[s.key].map(String);
      // Leaving the field shows the value the fight will use.
      const num = inp;
      num.addEventListener("change", () => {
        const v = parseFloat(num.value);
        num.value = String(Number.isFinite(v) ? inRange(s.key, WHOLE_KEYS.includes(s.key) ? Math.round(v) : v) : s.default);
        num.dispatchEvent(new Event("input"));
      });
    }
    inp.id = id;
    inp.value = String(fieldValues[s.key] !== undefined ? fieldValues[s.key] : s.default);
    const mark = () => wrap.classList.toggle("changed", Math.abs(parseFloat(inp.value) - s.default) > 1e-9);
    inp.addEventListener(inp.tagName === "SELECT" ? "change" : "input", () => {
      const v = inRange(s.key, parseFloat(inp.value));
      if (Number.isFinite(v) && Math.abs(v - s.default) > 1e-9) fieldValues[s.key] = v; else delete fieldValues[s.key];
      mark();
      countAdvanced();
      // Changing the dummy means you want to fight it.
      if (DUMMY_KEYS.includes(s.key) && enemyMode() !== "dummy") { $("emodeDummy").checked = true; renderEnemies(); }
      else if (DUMMY_KEYS.includes(s.key)) dummyNote();
    });
    mark();
    wrap.append(l, inp);
    return wrap;
  }
  function buildFightForm() {
    const byKey = new Map(meta.settings.map((s) => [s.key, s]));
    const box = $("fightBox");
    box.querySelectorAll(".field, .sub").forEach((n) => n.remove());
    for (const k of BASIC_KEYS) if (byKey.has(k)) box.append(field(/** @type {SimMetaSetting} */ (byKey.get(k)), false));  // short names only; Advanced settings explain each
    const grid = $("advGrid");
    grid.textContent = "";
    // realistic: the Fight switch up top. tick_hz: server ticks stay off on the site until the archive check backs them.
    const placed = new Set([...BASIC_KEYS, ...DUMMY_KEYS, "team_size", "realistic", "tick_hz"]);
    const groups = ADVANCED.map(([name, keys]) => {
      keys.forEach((k) => placed.add(k));
      return /** @type {[string, string[]]} */ ([name, keys.filter((k) => byKey.has(k))]);
    });
    // Settings the engine adds later still show up, in the first group.
    groups[0][1].push(...meta.settings.map((s) => s.key).filter((k) => !placed.has(k)));
    for (const [name, keys] of groups) {
      const fs = document.createElement("fieldset");
      const lg = document.createElement("legend"); lg.textContent = T(name); fs.append(lg);
      if (keys.includes("combo_order")) fs.id = "castBox";
      if (!keys.length) continue;
      for (const k of keys) fs.append(field(/** @type {SimMetaSetting} */ (byKey.get(k))));
      grid.append(fs);
    }
    if (champ) renderCombo();
    renderEnemies();
    countAdvanced();
  }
  // Cast order when several abilities are ready; defaults to the champion's recommended combo.
  function renderCombo() {
    const box = $("castBox");
    if (!box || !champ) return;
    box.querySelectorAll(".combo-field").forEach((n) => n.remove());
    const wrap = document.createElement("div"); wrap.className = "field combo-field";
    const l = document.createElement("label"); l.htmlFor = "comboInput"; l.textContent = T("Combo (cast order), for example EQRW");
    const combo = document.createElement("input");
    combo.id = "comboInput"; combo.type = "text"; combo.maxLength = 4; combo.autocomplete = "off";
    combo.value = combos[champ.id] || defaultCombo();
    const mark = () => { wrap.classList.toggle("changed", combo.value !== defaultCombo()); countAdvanced(); };
    combo.addEventListener("input", () => {
      combo.value = combo.value.toUpperCase().replace(/[^QWER]/g, "");
      combos[champ.id] = combo.value;
      mark();
    });
    wrap.append(l, combo);
    box.prepend(wrap);
    box.prepend(/** @type {HTMLLegendElement} */ (box.querySelector("legend")));
    mark();
  }
  // "Advanced settings (2 changed)", so changes hidden in the closed section aren't forgotten.
  function countAdvanced() {
    const n = $("advGrid").querySelectorAll(".field.changed, .enemy.changed").length;
    $("advCount").textContent = n ? T("({n} changed)", { n }) : "";
  }

  // Advanced settings open in a dialog and only count once applied: Cancel (or Esc) puts back what was there.
  /** @type {{fields: Record<string, number>, combos: Record<string, string>, picks: SimPanelPick[] | null, emode: string} | null} */
  let advSnap = null;
  function openAdvanced() {
    if ($("advDialog").open) return;
    advSnap = { fields: { ...fieldValues }, combos: { ...combos }, picks: picks && JSON.parse(JSON.stringify(picks)), emode: enemyMode() };
    $("advDialog").showModal();
    // Focus the heading, not the first field: a focused champion menu opens by itself on some browsers.
    $("advTitle").focus();
  }
  /** @param {boolean} apply */
  function closeAdvanced(apply) {
    const snap = advSnap;
    advSnap = null;
    if (!apply && snap) {
      for (const k of Object.keys(fieldValues)) delete fieldValues[k];
      Object.assign(fieldValues, snap.fields);
      for (const k of Object.keys(combos)) delete combos[k];
      Object.assign(combos, snap.combos);
      picks = snap.picks;
      /** @type {HTMLInputElement} */ (document.querySelector(`input[name="emode"][value="${snap.emode}"]`)).checked = true;
      if (meta) buildFightForm();
    } else if (apply) status(T("Advanced settings applied. Simulate to see them."));
    countAdvanced();
    if ($("advDialog").open) $("advDialog").close();
    $("advBtn").focus();
  }
  $("advBtn").addEventListener("click", openAdvanced);
  $("advApply").addEventListener("click", () => closeAdvanced(true));
  $("advCancel").addEventListener("click", () => closeAdvanced(false));
  $("advDialog").addEventListener("cancel", (e) => { e.preventDefault(); closeAdvanced(false); });

  // ---------- running ----------
  /** @param {boolean} withBuild @returns {string[]} */
  function args(withBuild) {
    const a = ["--champ", champ.id, "--json", "--trace", "/trace.json", ...patchArgs()];
    if (mode !== "damage") a.push("--metric", mode);
    /** @type {[string, number][]} */
    const set = Object.entries(fieldValues).filter(([k]) => !DUMMY_KEYS.includes(k) || enemyMode() === "dummy");
    if (enemyMode() === "dummy") set.push(["fixed_target", 1]);
    if (simple()) set.push(["realistic", 0]);
    if (set.length) a.push("--set", set.map(([k, v]) => `${k}=${v}`).join(","));
    if (enemyMode() === "pick")
      a.push("--team", /** @type {SimPanelPick[]} */ (picks).slice(0, teamSize()).map((p) => {
        const c = changedBuild(p);  // a changed build replaces the enemy's own
        return [p.id, ...Object.entries(p.stats).map(([k, v]) => `${k}=${v}`),
          ...(c.items ? ["items=" + p.items.join("+")] : []), ...(c.augs ? ["augs=" + p.augs.join("+")] : [])].join(":");
      }).join(","));
    const comboInput = $("comboInput");
    const combo = comboInput ? comboInput.value : "";
    if (combo && combo !== defaultCombo()) {
      if (new Set(combo).size !== combo.length) throw new Error(T("Use each of Q, W, E and R at most once in the combo."));
      a.push("--combo", combo);
    }
    // The headliner's level: K'Sante's sticker is one level more, up to its cap of 19.
    if (headliner === "heartsteel" && stickers.includes("sticker_ksante")) {
      const s = meta.settings.find((x) => x.key === "level");
      const lv = fieldValues.level !== undefined ? fieldValues.level : s ? s.default : 18;
      const at = a.indexOf("--set");
      const lvl = `level=${Math.min(19, lv + 1)}`;
      if (at >= 0) a[at + 1] = a[at + 1].split(",").filter((x) => !x.startsWith("level=")).concat(lvl).join(",");
      else a.push("--set", lvl);
    }
    const extra = extraAugs();
    if (extra.length) a.push("--extra-augs", extra.join(","));
    if (anyAugs) a.push("--any-augments");
    if (augmentSlots() !== 4) a.push("--augment-slots", String(augmentSlots()));
    if (withBuild) {
      const b = chosenBuild();
      if (!b.items.length) throw new Error(T("Pick at least one item."));
      a.push("--items", b.items.join(","));
      if (b.augs.length) a.push("--augs", b.augs.join(","));
    }
    return a;
  }
  /** @param {boolean} withBuild */
  async function run(withBuild) {
    if (busy || !meta) return;
    /** @type {string[]} */
    let a;
    try { a = args(withBuild); } catch (e) { status(/** @type {Error} */ (e).message, "err"); return; }
    busy = true;
    lock(true);
    const isSimple = simple();
    status(withBuild ? T("Simulating 2,000 fights…") : T("Searching item and augment builds. This takes a few seconds…"), "busy");
    const t0 = performance.now();
    const r = await call(a);
    busy = false;
    lock(false);
    if (!r.ok || !r.trace) {
      status((r.stderr || T("The simulation failed.")).replace(/^error:\s*/, ""), "err");
      return;
    }
    /** @type {SimBuildsResult} */
    const res = JSON.parse(r.stdout);
    /** @type {SimTrace} */
    const tr = JSON.parse(r.trace);
    tr.patch = patch;
    tr.simple = isSimple;
    const best = res.builds[0].summary;
    const def = RV().defaultTrace().summary.mean_dps;
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    const M = RV().modes[mode], fmt = RV().modeValue;
    const defSum = RV().defaultTrace().summary;
    const defVal = mode === "damage" ? def : defSum[M.key];
    const where = (patch === "pbe" ? T("Done in {s} s on the PBE patch.", { s: secs }) : T("Done in {s} s.", { s: secs })) + " " +
      (isSimple ? T("Perfect-play fight: every hit lands and items are timed perfectly.") + " " : "");
    // The default setup is always a Realistic fight, so in Simple the comparison says so.
    const defText = (/** @type {string} */ v) => (isSimple ? T("The default setup averaged {v} in a Realistic fight.", { v }) : T("The default setup averaged {v}.", { v }));
    const after = T("The replay above now shows a typical fight with these settings.");
    const alive = best.time_alive.toFixed(1), dps = Math.round(best.mean_dps).toLocaleString();
    if (mode === "damage")
      status(where + T("Average DPS {dps} (±{ci}), alive for {alive} s on average.", { dps, ci: Math.round(best.ci95), alive }) + " " +
        defText(Math.round(def).toLocaleString()) + " " + after);
    else
      status(where + T("{mode}: {v} per fight on average, alive for {alive} s (average DPS {dps}).", { mode: M.label, v: fmt(mode, best[M.key]), alive, dps }) + " " +
        (defVal !== undefined ? defText(fmt(mode, defVal)) + " " : "") + after);
    // ▲/▼ against the default setup, coloured.
    const change = defVal !== undefined ? (best[M.key] - defVal) / Math.max(1, defVal) : 0;
    if (Math.abs(change) >= 0.005) {
      const d = document.createElement("span");
      d.className = change > 0 ? "up" : "down";
      const vs = { pct: Math.abs(change * 100).toFixed(1), what: mode === "damage" ? "DPS" : M.label };
      d.textContent = ` ${change > 0 ? "▲" : "▼"} ` + (isSimple ? T("{pct}% {what} vs the Realistic default", vs) : T("{pct}% {what} vs default", vs));
      $("simStatus").append(d);
    }
    offerKitchen({ champion: champ.id, items: res.builds[0].build.items, augments: res.builds[0].build.augments,
      sim: { mode, mean_dps: best.mean_dps, survival_rate: best.survival_rate, time_alive: best.time_alive } }, patch === "live", isSimple);
    showAlternatives(withBuild ? [] : res.builds);
    RV().showTrace(tr);
    trace = tr;
    fillFromTrace();
  }
  // ---------- The Kitchen ----------
  // A simulated build can be sent to The Kitchen with a title and a few words, by a signed-in visitor.
  // It goes into The Kitchen's review queue (POST /api/kitchen/submissions) and shows there once accepted.
  /** @type {SimKitchenBuild | null} */
  let kitchen = null;
  const entry = (/** @type {"items" | "augments"} */ list, /** @type {string} */ key) => (meta && meta[list].find((e) => e.key === key)) || null;
  // Only Realistic fights go, so every build there is measured the same way.
  /** @param {SimKitchenBuild | null} build @param {boolean} [live] @param {boolean} [isSimple] */
  function offerKitchen(build, live, isSimple) {
    $("submitBox").hidden = !build;
    kitchen = build && live && !isSimple ? build : null;
    $("kitchenBtn").hidden = !kitchen;
    $("kitchenBtn").disabled = false;
    $("kitchenForm").hidden = true;
    $("kitchenNote").textContent = build && !live ? T("Only live-patch builds can go to The Kitchen.")
      : build && isSimple ? T("Only Realistic fights can go to The Kitchen.") : "";
  }
  // The site's bot check, when it's switched on: usually invisible, sometimes a box to tick under the button.
  /** @type {string | null} */
  let checkWidget = null;
  /** @returns {Promise<string>} */
  async function botCheck() {
    /** @type {{siteKey?: string, script?: string}} */
    const cfg = await fetch("/api/bot-check").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    if (!cfg.siteKey) return "";
    if (!window.turnstile) {
      await new Promise((ok, fail) => {
        const s = document.createElement("script");
        s.src = /** @type {string} */ (cfg.script); s.async = true; s.onload = ok;
        s.onerror = () => fail(new Error(T("The bot check couldn't load. Try again in a moment.")));
        document.head.append(s);
      });
    }
    let box = $("submitCheck");
    if (!box) { box = document.createElement("div"); box.id = "submitCheck"; $("submitBox").append(box); }
    // The script above sets window.turnstile.
    const turnstile = /** @type {SimTurnstile} */ (window.turnstile);
    if (checkWidget !== null) turnstile.remove(checkWidget);
    const into = box;
    return new Promise((ok, fail) => {
      checkWidget = turnstile.render(into, {
        sitekey: /** @type {string} */ (cfg.siteKey), appearance: "interaction-only",
        callback: ok,
        "error-callback": () => fail(new Error(T("The bot check didn't pass. Try again."))),
      });
    });
  }
  // The Kitchen's own messages come in English and are translated from its dictionary (/i18n/kitchen/).
  /** @type {Promise<Record<string, string>> | null} */
  let kitchenDict = null;
  /** @param {string} s */
  async function kitchenText(s) {
    if (window.I18N.lang === "en") return s;
    if (!kitchenDict) kitchenDict = fetch(`/i18n/kitchen/${window.I18N.lang}.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    return (await kitchenDict)[s] || s;
  }
  /** @param {string} text @param {{href: string, text: string}} [link] */
  function kitchenNote(text, link) {
    const n = $("kitchenNote");
    n.textContent = text;
    if (link) {
      const a = document.createElement("a");
      a.href = link.href; a.target = "_top"; a.textContent = link.text;
      n.append(" ", a);
    }
  }
  $("kitchenBtn").addEventListener("click", async () => {
    if (!kitchen) return;
    $("kitchenBtn").disabled = true;
    kitchenNote(T("Checking your account…"));
    /** @type {{signedIn?: boolean}} */
    const acct = await fetch("/api/account", { cache: "no-store" }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    $("kitchenBtn").disabled = false;
    if (!acct.signedIn) {
      kitchenNote(T("Sign in to send builds to The Kitchen."), { href: "/account", text: T("Sign in") });
      return;
    }
    kitchenNote("");
    $("kitchenBtn").hidden = true;
    $("kitchenForm").hidden = false;
    $("kitchenTitle").focus();
  });
  $("kitchenCancel").addEventListener("click", () => {
    $("kitchenForm").hidden = true;
    $("kitchenBtn").hidden = !kitchen;
    kitchenNote("");
  });
  $("kitchenForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!kitchen) return;
    const title = $("kitchenTitle").value.trim(), description = $("kitchenDesc").value.trim();
    if (title.length < 3) { kitchenNote(T("Give your build a title of at least 3 characters.")); $("kitchenTitle").focus(); return; }
    if (description.length < 20) { kitchenNote(T("Write at least 20 characters on why it works.")); $("kitchenDesc").focus(); return; }
    $("kitchenSend").disabled = true;
    kitchenNote(T("Sending…"));
    try {
      const check = await botCheck();
      /** @type {SimKitchenBuild & {title: string, description: string, lang: string, item_ids: number[], augment_ids: number[], item_names: string[], augment_names: string[], check?: string}} */
      const body = {
        ...kitchen, title, description, lang: window.I18N.lang,
        // Ids for the names in other languages, and the English names, both in build order.
        item_ids: /** @type {number[]} */ (kitchen.items.map((k) => entry("items", k)?.id).filter(Boolean)),
        augment_ids: /** @type {number[]} */ (kitchen.augments.map((k) => entry("augments", k)?.id).filter(Boolean)),
        item_names: /** @type {string[]} */ (kitchen.items.map((k) => entry("items", k)?.en).filter(Boolean)),
        augment_names: /** @type {string[]} */ (kitchen.augments.map((k) => entry("augments", k)?.en).filter(Boolean)),
      };
      if (check) body.check = check;
      const r = await fetch("/api/kitchen/submissions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      /** @type {{error?: string}} */
      const b = await r.json().catch(() => ({}));
      if (r.status === 401) {
        kitchenNote(T("Sign in to send builds to The Kitchen."), { href: "/account", text: T("Sign in") });
        return;
      }
      if (r.status === 404) throw new Error(T("Submissions open soon."));
      if (!r.ok) throw new Error(b.error ? await kitchenText(b.error) : "");
      $("kitchenForm").hidden = true;
      $("kitchenTitle").value = ""; $("kitchenDesc").value = "";
      kitchen = null;
      kitchenNote(T("Sent! It shows in The Kitchen once it's approved."));
    } catch (err) {
      kitchenNote(/** @type {Error} */ (err).message || T("The Kitchen couldn't be reached. Try again in a moment."));
    } finally {
      $("kitchenSend").disabled = false;
    }
  });

  /** @param {SimBuildsResult["builds"]} builds */
  function showAlternatives(builds) {
    const box = $("alts");
    box.textContent = "";
    box.hidden = builds.length < 2;
    if (builds.length < 2) return;
    const h = document.createElement("div"); h.className = "sub"; h.textContent = T("Other strong builds (click to load into the build slots)");
    box.append(h);
    const name = (/** @type {string} */ k, /** @type {SimMetaEffect[]} */ list) => (list.find((x) => x.key === k) || { name: k }).name;
    builds.slice(1).forEach((b) => {
      const btn = document.createElement("button"); btn.type = "button";
      const M = RV().modes[mode];
      const dps = document.createElement("b"); dps.textContent = RV().modeValue(mode, b.summary[M.key]);
      const txt = document.createElement("span");
      txt.textContent = b.build.items.map((k) => name(k, meta.items)).join(", ") + " | " + b.build.augments.map((k) => name(k, meta.augments)).join(", ");
      btn.append(dps, txt);
      btn.addEventListener("click", () => {
        trace = { build: { items: b.build.items.map((key) => ({ key })), augments: b.build.augments.map((key) => ({ key })) }, fight: trace.fight };
        fillFromTrace();
        run(true);
      });
      box.append(btn);
    });
  }

  $("runBuild").addEventListener("click", () => run(true));
  $("findBest").addEventListener("click", () => run(false));
})();
