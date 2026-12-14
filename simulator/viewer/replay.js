// Fight replay for the ARAM Mayhem simulator. Plays a traced fight (mayhem_sim --trace)
// on a canvas. Fighters are animated 3D models (models3d.js) posed from the timeline, and
// enemies cast their own abilities; ability preview clips are the fallback when your
// champion has no model. Data comes from replay-data/.
(() => {
  "use strict";
  const DATA = "replay-data/";
  // full.html draws the fight with 3D models; index.html ("Performance mode") draws it in 2D with
  // champion icons. Everything else (fights, panel, sounds, controls) is the same in both.
  const FULL = document.documentElement.dataset.edition === "full";
  const BUST = "?v=" + (window.REPLAY_VERSION || "0");
  /** @type {Record<string, string>} */
  const SLOT_COLORS = { P: "#ffd36b", Q: "#4fc3f7", W: "#7bd88f", E: "#f4b860", R: "#e66ad2" };
  // Floating combat text as the game draws it. Colours: [fill, outline] per kind. Motion, in px of a 1080p screen:
  // sideways speed (alternating right and left), upward speed, pull (sideways, down), start offset and random jitter;
  // it pops in larger and settles over `shrink` s, stays for `hold` s, then fades over `fade` s.
  /** @type {Record<string, [string, string]>} */
  const FLOAT_COLORS = { physical: ["#ff8c34", "#190d05"], magic: ["#00b0f0", "#001219"], true: ["#ffffff", "#191919"], heal: ["#4cf854", "#232323"] };
  const FLOAT = {
    hit: { vx: [50, 65], vy: [150, 180], pull: [0, 500], at: [0, 0], jitter: 0, shrink: 0.15, pop: 0.5, scale: 1, hold: 0.4, fade: 0.45 },
    crit: { vx: [90, 105], vy: [190, 210], pull: [-40, 625], at: [25, 10], jitter: 20, shrink: 0.1, pop: 0.35, scale: 1.75, hold: 0.4, fade: 0.45 },
    heal: { vx: [0, 0], vy: [110, 110], pull: [0, 0], at: [0, 40], jitter: 0, shrink: 0.15, pop: 0.5, scale: 0.9, hold: 0.3, fade: 0.45 },
  };
  const FLOAT_SIZE = 27;  // px at 1080p
  /** @type {Record<string, HTMLImageElement>} */
  const CRIT_ICONS = {};
  for (const [kind, file] of [["physical", "criticon"], ["magic", "criticonmagic"], ["true", "criticontrue"]]) {
    const im = new Image();
    im.src = "/assets/ux/floatingtext/" + file + ".png";
    CRIT_ICONS[kind] = im;
  }
  // What the simulator measures (the Mode picker in sim-panel.js): damage per second, or per fight the damage
  // you take, the damage you mitigate, the Health you restore and the seconds of crowd control you deal.
  /** @type {Record<string, SimMode>} */
  const MODES = {
    damage: { get label() { return T("Damage"); }, key: "mean_dps", fight: "total_damage", now: (s) => s.damage },
    taken: { get label() { return T("Damage taken"); }, key: "damage_taken", fight: "damage_taken", now: (s) => s.taken },
    mitigated: { get label() { return T("Damage mitigated"); }, key: "damage_mitigated", fight: "damage_mitigated", now: (s) => s.mitigated },
    healing: { get label() { return T("Healing done"); }, key: "healing", fight: "healing", now: (s) => s.healing },
    shielding: { get label() { return T("Shielding"); }, key: "shielding", fight: "shielding", now: (s) => s.shielded },
    cc: { get label() { return T("Crowd control"); }, key: "cc_seconds", fight: "cc_seconds", now: (s) => s.ccDealt, seconds: true },
  };
  /** @param {string} m @param {number | undefined} v */
  const modeValue = (m, v) => (MODES[m].seconds ? T("{n} s", { n: (v || 0).toFixed(1) }) : Math.round(v || 0).toLocaleString());
  let mode = "damage";
  const SOURCE_COLORS = ["#c9d6e2", SLOT_COLORS.Q, SLOT_COLORS.W, SLOT_COLORS.E, SLOT_COLORS.R, "#b9a3ff", SLOT_COLORS.P];
  /** @type {Record<string, number>} */
  const SLOT_COL = { P: 1, Q: 2, W: 3, E: 4, R: 5 };
  // The site's settings menu (gear) saves {motion, sound, graphics, ...} as JSON under "deeparam-settings"
  // and fires a "deeparam-settings" event on its page. This viewer is embedded on the same origin, so it
  // reads the key and listens on the parent page (and for storage events, which cover other tabs).
  const SETTINGS_KEY = "deeparam-settings";
  /** @typedef {{motion?: string, sound?: boolean, graphics?: string, announcer?: string}} SiteSettings */
  /** @returns {SiteSettings} */
  const siteSettings = () => { try { return JSON.parse(/** @type {string} */ (localStorage.getItem(SETTINGS_KEY))) || {}; } catch (e) { return {}; } };
  /** @param {() => void} fn */
  const onSettings = (fn) => {
    window.addEventListener("storage", (e) => { if (e.key === SETTINGS_KEY || e.key === null) fn(); });
    window.addEventListener("deeparam-settings", fn);
    try { if (window.parent !== window) window.parent.addEventListener("deeparam-settings", fn); } catch (e) { /* not same-origin */ }
  };
  const systemReduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const readMotion = () => { const m = siteSettings().motion; return m === "reduce" || (m !== "full" && systemReduce); };
  let reduceMotion = readMotion();
  onSettings(() => { reduceMotion = readMotion(); });
  /** @template {keyof SimReplayElements} K @param {K} id @returns {SimReplayElements[K]} */
  const $ = (id) => /** @type {SimReplayElements[K]} */ (/** @type {unknown} */ (document.getElementById(id)));
  // The play button is an icon (2026-12-07): its name and tooltip say what pressing it does.
  /** @param {boolean} on */
  function showPlay(on) {
    const b = $("play");
    if (on) b.dataset.on = "1"; else delete b.dataset.on;
    b.setAttribute("aria-label", on ? T("Pause") : T("Play"));
    b.title = on ? T("Pause") : T("Play");
  }

  // index and traces are null until index.json is in, and champ, trace and fight until the first fight loads
  // (load()); what reads them runs after.
  let index = /** @type {SimIndex} */ (/** @type {unknown} */ (null));
  let traces = /** @type {Record<string, SimTrace>} */ (/** @type {unknown} */ (null));
  /** @type {Map<string, SimIndexChampion>} */
  let byId = new Map();
  // Game art loaded at run time (not in the repo); a page that can't reach it falls back to
  // copies in replay-data/art/ when they're there.
  const CDRAGON = "/assets/cd/latest/";
  /** @param {string[]} urls @param {(im: HTMLImageElement) => void} done */
  function loadImage(urls, done) {
    if (!urls.length) return;
    const im = new Image();
    im.onload = () => done(im);
    im.onerror = () => loadImage(urls.slice(1), done);
    im.src = urls[0];
  }
  // A Poro for Poro Charge.
  /** @type {HTMLImageElement | null} */
  let poroImg = null;
  loadImage([CDRAGON + "game/assets/spells/icons2d/porocharge_quest2.png", DATA + "art/poro.png"], (im) => { poroImg = im; });
  const PORO_SPEED = 900, PORO_WIDTH = 420; // match poro_speed and poro_width in data/augments.json
  const ATTACK_MISSILE = 2000;  // basic attack missile speed (u/s); the simulator applies the hit at once
  // Which abilities move their caster (dash or blink), from each spell's tags.
  /** @type {Record<string, SimAnimEntry>} */
  let anims = {};
  fetch(DATA + "anims.json" + BUST).then((r) => (r.ok ? r.json() : {})).then((/** @type {Record<string, SimAnimEntry>} */ a) => {
    for (const [k, v] of Object.entries(a)) anims[k.toLowerCase()] = v;
  }).catch(() => {});
  // Champions the game data doesn't cover fall back to index.json's "dash" (from the ability descriptions).
  /** @param {string} id @param {string} slot @returns {string | null} */
  const moveOf = (id, slot) => {
    const a = anims[String(id).toLowerCase()];
    if (a) return (/** @type {Record<string, {move?: string | null}>} */ (a)[slot] || {}).move || null;
    const c = byId.get(String(id).toLowerCase());
    return c && c.dash && c.dash.includes(slot) ? "dash" : null;
  };
  let champ = /** @type {SimIndexChampion} */ (/** @type {unknown} */ (null));
  let trace = /** @type {SimTrace} */ (/** @type {unknown} */ (null));
  let fight = /** @type {SimFight} */ (/** @type {unknown} */ (null));
  let t = 0, playing = true, speed = 1, lastFrame = 0;
  // The true 5v5 (?team=N, the Fight tab's 2v2 to 5v5 presets): the fight team.html sent, prepared (prepareTeam).
  const TEAM = /[?&]team=\d/.test(location.search);
  /** @type {SimTeamFight | null} */
  let team = null;
  /** @type {Map<number, {x: number, y: number, hp?: number, wx?: number, wy?: number}>} */
  const shown = new Map(); // enemy uid -> displayed {x, y, hp}
  /** @type {Record<string, SimTrace>} */
  const custom = {};       // champion id -> trace the user simulated with their own settings

  // ---------- loading ----------
  // Item icons for the results build: each item's file (tools/build_item_icons.py) in the site's copy of the
  // official images, whose version the site's asset list names. Until both are in (or without them, outside the
  // site) items show their names.
  /** @type {(id: number) => string | null} */
  let itemIcon = () => null;
  Promise.all([
    fetch(DATA + "item-icons.json" + BUST).then((r) => r.json()),
    fetch("/assets/manifest.json").then((r) => r.json()),
  ]).then((/** @type {[Record<string, string>, {ddragon_version?: string}]} */ [files, m]) => {
    if (!m.ddragon_version) return;
    itemIcon = (id) => { const f = files[id]; return !f ? null : f[0] === "/" ? f : "/assets/dd/" + m.ddragon_version + "/img/item/" + f; };
    if (trace) renderBuild();
  }).catch(() => {});
  // Abilities whose missile ends on the first champion it hits (hooks, Ezreal's Q), by champion id:
  // from the small effects index, so the 2D shapes stop there too without loading any effect.
  /** @type {Record<string, string[]>} */
  let stopsOnHit = {};
  /** @param {string} dir @returns {Promise<{stop?: Record<string, string[]>} | null>} */
  const readStops = (dir) => fetch(dir + "index.json" + BUST).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  readStops("/assets/vfx/").then((m) => m || readStops(DATA + "vfx/")).then((m) => { if (m && m.stop) stopsOnHit = m.stop; });
  Promise.all([
    fetch(DATA + "index.json" + BUST).then((r) => r.json()),
    window.I18N.ready,
  ]).then((/** @type {[SimIndex, void]} */ [idx]) => {
    index = idx; traces = {};
    for (const c of index.champions) { c.name = NAME("champions", c.id, c.name); byId.set(c.id.toLowerCase(), c); }
    // The true 5v5 (?team=N) waits for team.html's fight instead of opening a champion's.
    if (TEAM) { teamReady(); return; }
    const sel = $("champ");
    const list = index.champions.slice().sort((a, b) => a.name.localeCompare(b.name));
    for (const c of list) sel.add(new Option(c.name, c.id));
    // #Jinx, or #Jinx&items=a,b&augs=c,d for a shared build (simulated by sim-panel.js).
    const hashParts = decodeURIComponent(location.hash.slice(1)).split("&");
    const fromHash = hashParts[0].toLowerCase();
    const linked = new URLSearchParams(hashParts.slice(1).join("&"));
    const linkedItems = linked.get("items");
    if (linkedItems) window.linkedBuild = { champion: fromHash, items: linkedItems.split(",").filter(Boolean), augs: (linked.get("augs") || "").split(",").filter(Boolean) };
    // A champion named in the link, else a random one each visit.
    const start = byId.get(fromHash) ||
      list[Math.floor(Math.random() * list.length)];
    sel.value = start.id;
    load(start.id);
  }).catch((err) => {
    $("title").textContent = T("Replays could not be loaded");
    $("state").textContent = T("Try reloading the page.") + " (" + err + ")";
  });

  // ---------- one champion's fight ----------
  // Each champion's trace is fetched when it is first shown (replay-data/traces/<id>.json, published by the
  // site's sync-embeds.mjs); local copies without that folder load the whole traces.json once instead.
  /** @type {Promise<Record<string, SimTrace>> | null} */
  let allTraces = null;
  /** @param {string} id */
  function getTrace(id) {
    if (traces[id]) return Promise.resolve();
    return fetch(DATA + "traces/" + encodeURIComponent(id) + ".json" + BUST)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((/** @type {SimTrace} */ tr) => { traces[id] = tr; })
      .catch(() => (allTraces = allTraces || fetch(DATA + "traces.json" + BUST).then((r) => r.json())).then((all) => { Object.assign(traces, all); }));
  }
  /** @type {string | null} */
  let loading = null;
  let started = false;
  /** @param {string} id */
  function load(id) {
    const c = byId.get(id.toLowerCase());
    if (!c) return;
    loading = c.id;
    getTrace(c.id).then(() => {
      if (loading !== c.id) return;
      loadNow(c.id);
      if (!started) {
        // The first fight is in: start the clock and the panel.
        started = true;
        loadedAt = performance.now();
        requestAnimationFrame(frame);
        if (window.onReplayData) window.onReplayData(index);
      }
    }).catch((err) => {
      $("state").textContent = T("Try reloading the page.") + " (" + err + ")";
    });
  }
  /** @param {string} id */
  function loadNow(id) {
    champ = /** @type {SimIndexChampion} */ (byId.get(id.toLowerCase()));
    trace = custom[champ.id] || traces[champ.id];
    fight = prepare(trace);
    t = 0; playing = true; shown.clear(); clipState.slot = null;
    showPlay(true);
    // Titles ("the Loose Cannon") are English only, so other languages show the name alone.
    $("title").textContent = champ.name;
    // The clock reads the fight's own length, as "This fight" does (site review 2026-12-12: 12.4 s there, 16.4 s here):
    // a fight that ends with your death plays on a few seconds after it (prepare), with the clock stopped at the end.
    $("total").textContent = fight.length.toFixed(1);
    try { history.replaceState(null, "", "#" + champ.id); } catch (e) { /* sandboxed */ }
    renderBuild();
    renderAbilities();
    setupClip();
    setupModels();
    drawTrack();
    if (window.onReplayLoad) window.onReplayLoad(champ, trace, !!custom[champ.id]);
  }

  // Hooks for the simulation settings panel (sim-panel.js).
  /** @type {SimReplayViewer} */
  window.ReplayViewer = {
    champion: () => champ,
    defaultTrace: () => traces[champ.id],
    showTrace(tr) { custom[champ.id] = tr; load(champ.id); },
    modes: MODES,
    modeValue,
    setMode(m) { mode = MODES[m] ? m : "damage"; if (trace) renderBuild(); },
    resetTrace() { delete custom[champ.id]; load(champ.id); },
    // Where everyone stands at time t in the loaded fight (renderer/tests/parity_positions.mjs compares
    // the C++ scene core with this).
    /** @param {number} time */
    worldAt(time) {
      if (!fight || !fight.positional) return null;
      const w = worldAt(fight, time);
      return { me: [w.me.x, w.me.y], m: Object.fromEntries([...w.m].map(([u, p]) => [u, [p.x, p.y]])) };
    },
  };

  // Turns the event list into lookups the renderer needs at any time t.
  /** @param {SimTrace} tr @returns {SimFight} */
  function prepare(tr) {
    const ev = tr.events;
    // A fight that ends with your death plays on for a few seconds after it (the enemies dance).
    const end = ev.find((e) => e.k === "end");
    const f = /** @type {SimFight} */ ({ duration: Math.max(tr.fight.duration, end ? end.t : 0), length: tr.fight.duration, engage: tr.fight.engage_at, maxHp: tr.fight.max_hp, events: ev,
      casts: [], attacks: [], procs: [], cc: [], kills: [], self: [], marks: [], spawns: new Map(), focus: [], numbers: [],
      ecc: [], heals: [], shields: [], toggles: [],
      damage: [], death: null, pos: [], geo: {}, poros: [], summons: [], sattacks: [], enemyCasts: new Map(), veils: [], positional: false });
    for (const a of tr.abilities || []) f.geo[a.slot] = a;
    /** @type {SimNumber | null} */
    let lastNum = null;
    for (const e of ev) {
      switch (e.k) {
        case "cast": f.casts.push(e); break;
        case "toggle": f.toggles.push(e); break;
        case "attack": f.attacks.push(e); break;
        case "proc": f.procs.push(e); break;
        case "cc": f.cc.push(e); break;
        case "kill": f.kills.push(e); break;
        case "ecc": f.ecc.push(e); break;
        case "heal": {
          // Healing pops up as one number per half second.
          const last = f.heals[f.heals.length - 1];
          if (last && e.t - last.t < 0.5) last.a += e.a || 0; else f.heals.push({ t: e.t, a: e.a || 0 });
          break;
        }
        case "shield": f.shields.push(e); break;
        case "self": f.self.push(e); break;
        case "death": f.death = e; f.self.push(e); break;
        // Defy and revive marks carry no Health, so they stay out of the Health samples.
        case "defy": case "revive": f.marks.push(e); break;
        case "spawn": f.spawns.set(e.u, e); break;
        case "pos": {
          // Where everyone stands: uid, x, y triples in game units; uid -1 is you.
          /** @type {Map<number, SimXY>} */
          const m = new Map();
          /** @type {SimXY | null} */
          let me = null;
          for (let i = 0; i + 2 < e.p.length; i += 3) {
            if (e.p[i] === -1) me = { x: e.p[i + 1], y: e.p[i + 2] };
            else m.set(e.p[i], { x: e.p[i + 1], y: e.p[i + 2] });
          }
          if (me) f.pos.push({ t: e.t, me, m });
          break;
        }
        case "focus": f.focus.push(e); break;
        case "poro": f.poros.push(e); break;
        // Summons (Daisy, Tibbers, Viego's souls): where and how long, and each of their attacks.
        case "summon": f.summons.push({ u: e.u, x: e.x, t: e.t, end: e.a !== undefined && e.a > 0 ? e.t + e.a : Infinity, at: { x: e.ax, y: e.ay } }); break;
        case "unsummon": for (const q of f.summons) if (q.u === e.u && q.t <= e.t) q.end = Math.min(q.end, e.t); break;
        case "sattack": f.sattacks.push(e); break;
        // Untargetable, stasis, invulnerable or stealthed (README.md, Targetability); an unveil ends a stealth early.
        case "veil": f.veils.push({ u: e.u === undefined ? -1 : e.u, x: e.x, t: e.t, a: e.a }); break;
        case "unveil": {
          const u = e.u === undefined ? -1 : e.u;
          for (const v of f.veils) if (v.u === u && (v.x === "invisible" || v.x === "camouflage") && v.t <= e.t && e.t < v.a) v.a = e.t;
          break;
        }
        case "damage": {
          f.damage.push(e);
          // Merge ticks that land together on one target so numbers stay readable.
          if (lastNum && lastNum.u === e.u && lastNum.x === e.x && e.t - lastNum.t < 0.12) lastNum.a += e.a || 0;
          else { lastNum = { t: e.t, u: e.u, x: e.x, a: e.a || 0, src: e.src }; f.numbers.push(lastNum); }
          break;
        }
      }
    }
    // A dash is recorded as two snapshots at the same moment; spread it over the time a
    // 1500 u/s dash takes (but before the next snapshot), so the model travels instead of teleporting.
    // Your blinks (Flash, Ezreal's E) stay instant.
    const me = String(tr.champion || (champ && champ.id) || "");
    const blinkAt = (/** @type {number} */ t) => f.casts.some((c) => Math.abs(c.t + (c.a || 0) - t) < 0.15 && moveOf(me, c.s) === "blink");
    for (let i = 1; i < f.pos.length; i++) {
      const a = f.pos[i - 1], b = f.pos[i], next = f.pos[i + 1];
      const dMe = Math.hypot(b.me.x - a.me.x, b.me.y - a.me.y);
      let d = 0;
      for (const [u, p] of b.m) { const q = a.m.get(u); if (q) d = Math.max(d, Math.hypot(p.x - q.x, p.y - q.y)); }
      const gap = b.t - a.t;
      if (dMe > d && blinkAt(b.t)) continue;
      d = Math.max(d, dMe);
      if (gap >= 0.02 && d / gap <= 2000) continue;
      const want = Math.min(a.t + d / 1500, next ? next.t - 0.01 : Infinity);
      if (want > b.t) b.t = want;
    }
    // Numbers landing on one target close together stack upward instead of on top of each other,
    // and, as in the game, each one flies off to the other side from the last.
    /** @type {Map<number, SimNumber>} */
    const recent = new Map();
    for (const n of f.numbers) {
      const prev = recent.get(n.u);
      n.fan = prev && n.t - prev.t < 0.25 ? (/** @type {number} */ (prev.fan) + 1) % 4 : 0;
      n.side = prev ? -(/** @type {number} */ (prev.side)) : 1;
      recent.set(n.u, n);
    }
    // When each slot is next cast, for the cooldown sweep.
    /** @type {Record<string, SimEvCast[]>} */
    const bySlot = {};
    for (const c of f.casts) (bySlot[c.s] = bySlot[c.s] || []).push(c);
    for (const list of Object.values(bySlot))
      list.forEach((c, i) => { c.next = i + 1 < list.length ? list[i + 1].t : f.duration; c.land = c.t + (c.a || 0); c.n = i; });
    f.enemyCasts = enemyCasts(f);
    // Traces from the positional simulator say where everyone stands; older ones don't.
    f.positional = f.pos.length > 1;
    if (f.positional) for (const c of f.casts) {
      c.from = worldAt(f, c.land).me;
      // A line's missile at its own speed (newer traces carry it) stays on screen until it reaches its range.
      const geo = f.geo[c.s] || /** @type {Partial<SimTraceAbility>} */ ({});
      if (c.x === "line" && geo.speed !== undefined && geo.speed > 0 && c.ax !== undefined)
        c.life = Math.max(0.6, (geo.range || Math.hypot(c.ax - c.from.x, c.ay - c.from.y)) / geo.speed + 0.3 - (c.fl || 0));
    }
    if (f.positional) for (const w of f.poros) w.from = worldAt(f, w.t).me;
    // A ranged attack's missile flies distance / speed and lands when the simulator applies the
    // hit (e.t); it leaves after the wind-up, so the animation starts wind-up + flight earlier.
    for (const a of f.attacks) {
      let fly = 0;
      if (tr.ranged) {
        const w = f.positional && worldAt(f, a.t), q = w && w.m.get(a.u);
        fly = q ? Math.min(0.6, Math.max(0.05, Math.hypot(q.x - w.me.x, q.y - w.me.y) / ATTACK_MISSILE)) : 0.18;
      }
      a.fly = fly;
      a.start = a.t - fly - (a.a || 0.3);
    }
    f.attacks.forEach((a, i) => { a.n = i; a.span = i + 1 < f.attacks.length ? f.attacks[i + 1].start - a.start : Infinity; });
    // Crits on attacks: tag the matching damage number.
    for (const a of f.attacks) if (a.f) {
      const n = f.numbers.find((n) => n.u === a.u && Math.abs(n.t - a.t) < 1e-6 && n.src === 0);
      if (n) n.crit = true;
    }
    return f;
  }

  // Enemies open with their recommended combo when they engage (data/combos.json), then
  // keep casting their basic abilities in that order every few seconds; R only once. Each crowd control on you is an enemy's ability landing, so a living enemy
  // casts one just before it (their R if it comes before the engage). The simulator
  // models enemy damage as a steady rate, so these casts set the animations only.
  /** @param {SimFight} f */
  function enemyCasts(f) {
    /** @type {Map<number, {born: number, died: number}>} */
    const life = new Map();
    /** @type {Map<number, string>} */
    const champs = new Map();
    for (const e of f.events) {
      if (e.k === "spawn") { life.set(e.u, { born: e.t, died: f.length }); champs.set(e.u, e.x); }
      else if (e.k === "kill" && life.has(e.u)) /** @type {{born: number, died: number}} */ (life.get(e.u)).died = e.t;
    }
    /** @param {number} u */
    const comboOf = (u) => ((byId.get(String(champs.get(u)).toLowerCase()) || /** @type {Partial<SimIndexChampion>} */ ({})).combo || "QWER").split("");
    /** @type {Map<number, SimEnemyCast[]>} */
    const out = new Map();
    for (const [u, L] of life) out.set(u, []);
    for (const c of f.cc) {
      const alive = [...life].filter(([, L]) => L.born <= c.t && c.t < L.died);
      if (!alive.length) continue;
      // The engine names whose ability it is; otherwise any living enemy.
      const by = c.c;
      const own = by && alive.find(([u]) => String(champs.get(u)).toLowerCase() === by.toLowerCase());
      const [u] = own || alive[Math.floor(c.t * 7) % alive.length];
      /** @type {SimEnemyCast[]} */ (out.get(u)).push({ t: Math.max(0, c.t - 0.3), s: /** @type {string} */ (own && c.s ? c.s : c.t < f.engage ? "R" : comboOf(u).find((x) => x !== "R")), cc: true });
    }
    for (const [u, L] of life) {
      const list = /** @type {SimEnemyCast[]} */ (out.get(u));
      // Their recommended combo on engaging (R included), then the basic abilities in the same order.
      const combo = comboOf(u);
      const basics = combo.filter((x) => x !== "R");
      let t = Math.max(L.born, f.engage) + 0.3 + ((u * 0.73) % 1.2);
      const usedR = list.some((c) => c.s === "R");
      for (const x of combo) {
        if (t >= L.died - 0.2) break;
        if (x === "R" && usedR) continue;
        list.push({ t, s: x }); t += 1.05;
      }
      for (let k = 0; basics.length; k++) {
        t += 1.6 + ((u * 1.37 + k) % 1.5);
        if (t >= L.died - 0.2) break;
        list.push({ t, s: basics[k % basics.length] });
      }
      list.sort((a, b) => a.t - b.t);
      // Keep casts apart so each animation can play out; crowd control wins a clash.
      /** @type {SimEnemyCast[]} */
      const kept = [];
      for (const c of list) {
        const last = kept[kept.length - 1];
        if (!last || c.t - last.t >= 1) kept.push(c);
        else if (c.cc && !last.cc) kept[kept.length - 1] = c;
      }
      /** @type {Record<string, number>} */
      const count = {};
      for (const c of kept) { c.n = count[c.s] || 0; count[c.s] = c.n + 1; }
      out.set(u, kept);
    }
    return out;
  }
  /** @param {number} uid @param {number} time */
  function enemyCastAt(uid, time) {
    /** @type {SimEnemyCast | null} */
    let cast = null;
    for (const c of fight.enemyCasts.get(uid) || []) { if (c.t > time) break; cast = c; }
    return cast && time - cast.t < castWindow("e" + uid, cast) ? cast : null;
  }

  // Summons out at `time` ("summon" events): Daisy and Tibbers stand where the fight's positions say (else
  // where they were summoned) and play their entrance, attacks and death; Viego takes a soul the moment it
  // drops, so a soul rises where the enemy fell and drifts into him. [{s, p: screen px, role, t, alpha}]
  const SUMMON_FADE = 0.6, SOUL_FOR = 0.9, SUMMON_ENTER = 0.8;
  /** @typedef {{s: SimSummonSpan, p: SimXY, role: string, t: number, alpha: number}} SummonNow */
  /** @param {number} time @param {SimWorld | null} world @param {(p: SimXY) => SimXY} scr @param {SimXY} me @returns {SummonNow[]} */
  function summonsAt(time, world, scr, me) {
    /** @type {SummonNow[]} */
    const out = [];
    for (const s of fight.summons) {
      const soul = s.x === "viegosoul", end = soul ? s.t + SOUL_FOR : Math.min(s.end, fight.duration);
      if (time < s.t || time > end + (soul ? 0 : SUMMON_FADE)) continue;
      let p = scr((world && world.m.get(s.u)) || s.at), role = "idle", t = time - s.t, alpha = 1;
      if (soul) {
        const k = Math.max(0, Math.min(1, (t - 0.4) / 0.5));
        p = { x: p.x + (me.x - p.x) * k, y: p.y + (me.y - p.y) * k };
        role = "respawn"; alpha = 1 - k;
      } else if (time > end) { role = "death"; t = time - end; alpha = Math.max(0, 1 - t / SUMMON_FADE); }
      else if (t < SUMMON_ENTER) role = "respawn";
      else {
        /** @type {SimEvSattack | null} */
        let hit = null;
        for (const a of fight.sattacks) { if (a.t > time) break; if (a.by === s.u) hit = a; }
        if (hit && time - hit.t < 0.6) { role = "attack"; t = time - hit.t; }
      }
      out.push({ s, p, role, t, alpha });
    }
    return out;
  }
  // The summons' HUD icons, for the 2D replay (next to their models; see tools/build_props3d.py).
  /** @type {Record<string, HTMLImageElement | null>} */
  const summonIcons = {};
  /** @param {string} name */
  function summonIcon(name) {
    if (!(name in summonIcons)) { summonIcons[name] = null; loadImage(["/assets/map3d/" + name + ".png"], (im) => { summonIcons[name] = im; }); }
    return summonIcons[name];
  }

  // Where everyone stands at time t (game units), between the recorded snapshots. out, when
  // given, is reused (its Map cleared) so the per-frame lookups don't allocate a Map each.
  /** @param {SimFight} f @param {number} time @param {SimWorld} [out] @returns {SimWorld} */
  function worldAt(f, time, out) {
    const P = f.pos;
    let lo = 0, hi = P.length - 1;
    if (time <= P[0].t) return P[0];
    if (time >= P[hi].t) return P[hi];
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (P[mid].t <= time) lo = mid; else hi = mid; }
    const a = P[lo], b = P[hi], k = (time - a.t) / Math.max(1e-6, b.t - a.t);
    /** @param {SimXY} p @param {SimXY | undefined} q */
    const mix = (p, q) => (q ? { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k } : p);
    const m = out ? out.m : new Map();
    m.clear();
    for (const [u, p] of a.m) m.set(u, mix(p, b.m.get(u)));
    // A unit that appears in the next snapshot stands where it will be (not at your feet).
    for (const [u, p] of b.m) if (!m.has(u)) m.set(u, p);
    const w = out || /** @type {SimWorld} */ ({});
    w.t = time; w.me = mix(a.me, b.me); w.m = m;
    return w;
  }
  const scratch = [0, 1, 2].map(() => /** @type {SimWorld} */ ({ m: new Map() }));
  // The view: the game's own camera (game-camera.js: its pitch, field of view and zoom), following the fight.
  // The 2D layer and the 3D models both go through it, so shapes, rings and bars sit on the models and the map.
  const GCAM = /** @type {SimGameCamera} */ (window.GameCamera);
  const LANE = 550;
  // A circle on the floor shows about this much as tall as it is wide (the camera's pitch; exact in the
  // middle of the screen).
  const FLOOR_TILT = GCAM.sinPitch;
  // Health relics on the 3D map, in game units along and across the lane (as worldAt's positions).
  const RELICS = [{ x: -250, y: -420 }, { x: 2650, y: 380 }, { x: -2900, y: 380 }, { x: 5400, y: -420 }];
  /** @type {{x: number | null, y: number, d: number}} */
  const cam = { x: null, y: 0, d: GCAM.zoomDefault };
  // Game units above the feet that stay on screen: the head, with its Health bar over it.
  const HEAD = 320;
  // Whether every fighter (feet on the floor, head above) is on screen, clear of the HUD.
  /** @param {SimCamView} v @param {SimXY[]} pts */
  function fits(v, pts) {
    const lx = v.W * 0.05, rx = v.W * 0.95, ty = v.H * 0.14, by = v.H * 0.9, o = { x: 0, y: 0 };
    for (const p of pts) {
      GCAM.project(v, p.x, p.y, 0, o);
      if (o.x < lx || o.x > rx || o.y > by) return false;
      GCAM.project(v, p.x, p.y, HEAD, o);
      if (o.y < ty || o.x < lx || o.x > rx) return false;
    }
    return true;
  }
  // How often the whole fight fits on screen at the game's zoom (window.replayCamFit, for tests): frames that fit, all.
  const camFit = { fit: 0, all: 0 };
  window.replayCamFit = camFit;
  // rate: playback speed, so the view keeps up with the fight at 2x and doesn't race it at 0.25x.
  /** @param {number} W @param {number} H @param {SimWorld} world @param {number} focus @param {number} dt @param {number} rate */
  function camera(W, H, world, focus, dt, rate) {
    // At the game's own zoom (its default, the widest it allows): everyone on the field when they fit, else
    // you and the enemy you're on, as a player keeps their own fight in view.
    const f = focus >= 0 && world.m.get(focus);
    /** @param {SimXY[]} pts */
    const middle = (pts) => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
      // With one enemy, between you and it (a little toward you); with more, the middle of the group.
      // Across the lane: the middle, kept near the lane's middle so its edges stay in view.
      return { x: pts.length > 2 ? (x0 + x1) / 2 : f ? world.me.x * 0.55 + f.x * 0.45 : world.me.x + 300,
        y: Math.max(-LANE / 2, Math.min(LANE / 2, (y0 + y1) / 2)) };
    };
    const all = [world.me, ...world.m.values()];
    /** @type {SimCamView} */
    const v = { x: 0, y: 0, d: GCAM.zoomDefault, W, H };
    let want = middle(all);
    v.x = want.x; v.y = want.y;
    const whole = fits(v, all);
    if (!whole) want = middle(f ? [world.me, f] : [world.me]);
    camFit.all++; if (whole) camFit.fit++;
    if (cam.x === null || dt <= 0 || dt > 0.5) { cam.x = want.x; cam.y = want.y; }
    else {
      const k = 1 - Math.exp(-dt * (rate || 1) * 3);
      cam.x += (want.x - cam.x) * k; cam.y += (want.y - cam.y) * k;
    }
    v.x = cam.x; v.y = cam.y;
    // A dash never carries you off screen while the view catches up.
    if (!fits(v, [world.me])) { cam.x = v.x = want.x; cam.y = v.y = want.y; }
    cam.d = v.d;
    return makeView(v);
  }
  // Floor points (game units) to screen px and back, for one camera view.
  /** @param {SimCamView} v */
  function makeView(v) {
    const o = { x: 0, y: 0 };
    return {
      cam: v, cx: v.x,
      // Px per game unit across the screen where the camera looks (kAt: at a given floor point).
      k: v.H / 2 / Math.tan((GCAM.fov * Math.PI) / 360) / v.d,
      /** @param {SimXY} p @param {number} [h] @returns {SimXY} */
      proj: (p, h) => GCAM.project(v, p.x, p.y, h || 0, { x: 0, y: 0 }),
      /** @param {number} px @param {number} py @returns {SimXY} */
      unproj: (px, py) => GCAM.unproject(v, px, py, { x: 0, y: 0 }),
      /** @param {SimXY} p */
      kAt(p) { const a = GCAM.project(v, p.x, p.y, 0, o).x; return (GCAM.project(v, p.x + 100, p.y, 0, o).x - a) / 100; },
    };
  }
  /** @typedef {ReturnType<typeof makeView>} SimView */
  // This frame's view, for the helpers that work on screen points (null without positions).
  /** @type {SimView | null} */
  let curView = null;
  // Game units between two screen points on the floor.
  /** @param {SimXY} a @param {SimXY} b */
  function floorDist(a, b) {
    if (!curView) return Math.hypot(b.x - a.x, b.y - a.y);
    const p = curView.unproj(a.x, a.y), q = curView.unproj(b.x, b.y);
    return Math.hypot(q.x - p.x, q.y - p.y);
  }
  // The screen point `dist` game units from screen point a toward b, along the floor.
  /** @param {SimXY} a @param {SimXY} b @param {number} dist @returns {SimXY} */
  function along(a, b, dist) {
    if (!curView) { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: a.x + (b.x - a.x) / l * dist, y: a.y + (b.y - a.y) / l * dist }; }
    const p = curView.unproj(a.x, a.y), q = curView.unproj(b.x, b.y), l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    return curView.proj({ x: p.x + (q.x - p.x) / l * dist, y: p.y + (q.y - p.y) / l * dist });
  }
  // Px per game unit across the screen at screen point p on the floor (sizes drawn there: rings, areas).
  /** @param {SimXY} p */
  function kAt(p) { return curView ? curView.kAt(curView.unproj(p.x, p.y)) : 1; }
  // A floor direction (game units, such as a velocity) at screen point p, as a screen offset.
  /** @param {SimXY} p @param {SimXY} v @returns {SimXY} */
  function screenDir(p, v) {
    if (!curView) return v;
    const l = Math.hypot(v.x, v.y) || 1, w = curView.unproj(p.x, p.y);
    const q = curView.proj({ x: w.x + (v.x / l) * 100, y: w.y + (v.y / l) * 100 });
    return { x: q.x - p.x, y: q.y - p.y };
  }

  // ---------- state at time t ----------
  // The running totals are kept between frames: playing forward only reads the events since the
  // last frame; a seek backwards, a restart or another fight starts over from the first event.
  /** @type {{fight: SimFight, time: number, i: number, enemies: Map<number, SimEnemyState>, focus: number, kills: number, damage: number, bySource: number[], healing: number, ccDealt: number} | null} */
  let acc = null;
  /** @param {number} time @returns {SimFrameState} */
  function stateAt(time) {
    if (!acc || acc.fight !== fight || time < acc.time) {
      acc = { fight, time: 0, i: 0, enemies: new Map(), focus: -1, kills: 0, damage: 0,
        bySource: (trace.sources || []).map(() => 0), healing: 0, ccDealt: 0 };
    }
    const ev = fight.events;
    for (; acc.i < ev.length; acc.i++) {
      const e = ev[acc.i];
      if (e.t > time) break;
      if (e.k === "spawn") acc.enemies.set(e.u, { uid: e.u, champ: e.x, hp: e.hp, max: e.max, born: e.t, died: null });
      else if (e.k === "focus") acc.focus = e.u;
      else if (e.k === "damage") {
        const en = acc.enemies.get(e.u);
        if (en) en.hp = e.hp;
        acc.damage += e.a || 0;
        if (e.src !== undefined && e.src >= 0) acc.bySource[e.src] += e.a || 0;
      } else if (e.k === "kill") {
        const en = acc.enemies.get(e.u);
        if (en) { en.hp = 0; en.died = e.t; }
        acc.kills++;
      } else if (e.k === "heal" && e.tot) acc.healing = e.tot;
      else if (e.k === "ecc" && e.tot) acc.ccDealt = e.tot;
    }
    acc.time = time;
    /** @type {SimFrameState} */
    const s = { enemies: acc.enemies, focus: acc.focus, kills: acc.kills, damage: acc.damage, bySource: acc.bySource, selfHp: fight.maxHp,
      cc: false, dead: false, taken: 0, mitigated: 0, shielded: 0, healing: acc.healing, ccDealt: acc.ccDealt };
    // Own HP falls steadily between samples.
    const S = fight.self;
    let lo = 0, hi = S.length;  // first sample after time
    while (lo < hi) { const mid = (lo + hi) >> 1; if (S[mid].t <= time) lo = mid + 1; else hi = mid; }
    const prev = lo > 0 ? S[lo - 1] : null, next = lo < S.length ? S[lo] : null;
    if (prev) {
      s.selfHp = prev.hp;
      s.shield = prev.sh || 0;
      s.taken = prev.tk || 0;
      s.mitigated = prev.mt || 0;
      s.shielded = prev.ab || 0;
      if (next && next.t > prev.t) {
        const k = (time - prev.t) / (next.t - prev.t);
        s.selfHp = prev.hp + (next.hp - prev.hp) * k;
        s.shield = (prev.sh || 0) + ((next.sh || 0) - (prev.sh || 0)) * k;
        if (next.tk !== undefined) s.taken += (next.tk - s.taken) * k;
        if (next.mt !== undefined) s.mitigated += (next.mt - s.mitigated) * k;
        s.shielded += ((next.ab || 0) - s.shielded) * k;
      }
      // Shields end on their own between samples.
      if (/** @type {number} */ (s.shield) > 0 && !fight.shields.some((sh) => sh.t <= time && time < sh.t + (sh.l || 0))) s.shield = 0;
    }
    s.dead = !!(fight.death && fight.death.t <= time);
    if (s.dead) { s.selfHp = 0; s.shield = 0; }
    const myCc = fight.cc.find((c) => c.t <= time && time < c.a);
    s.cc = !!myCc;
    s.ccOn = myCc || null;
    return s;
  }
  // Your crowd control on an enemy at time t: the one that ends last.
  /** @param {number} uid @param {number} time */
  function enemyCc(uid, time) {
    /** @type {SimEvEcc | null} */
    let best = null;
    for (const c of fight.ecc) {
      if (c.t > time) break;
      if (c.u === uid && time < c.a && (!best || c.a > best.a)) best = c;
    }
    return best;
  }
  // The state someone is in at time t (uid -1: you), strongest first: stasis, invulnerable, untargetable, then stealth.
  const VEIL_RANK = ["stasis", "invulnerable", "untargetable", "invisible", "camouflage"];
  /** @param {number} uid @param {number} time @returns {string | null} */
  function veilAt(uid, time) {
    let best = null;
    for (const v of fight.veils) {
      if (v.t > time) break;
      if (v.u === uid && time < v.a && (best === null || VEIL_RANK.indexOf(v.x) < VEIL_RANK.indexOf(best))) best = v.x;
    }
    return best;
  }
  // How a state shows: the model fades while it can't be targeted or seen; a golden ring marks no damage taken.
  // [label, ring colour, model opacity]
  /** @type {Record<string, [string, string, number]>} */
  const VEIL_LOOK = {
    stasis: ["STASIS", "#ffd36b", 1], invulnerable: ["INVULNERABLE", "#ffd36b", 1],
    untargetable: ["UNTARGETABLE", "#dce6f3", 0.35], invisible: ["INVISIBLE", "#9a7bff", 0.35],
    camouflage: ["CAMOUFLAGED", "#9a7bff", 0.5],
  };
  // A ring around someone in a state (dashed while untargetable or unseen), and its name under them.
  /** @param {CanvasRenderingContext2D} g @param {number} x @param {number} y @param {number} rad @param {string} kind @param {number} u @param {number | null} labelY */
  function veilRing(g, x, y, rad, kind, u, labelY) {
    const look = VEIL_LOOK[kind];
    if (!look) return;
    const [label, ring, alpha] = look;
    g.strokeStyle = ring; g.lineWidth = 2.5 * u;
    if (alpha < 1) g.setLineDash([6 * u, 5 * u]);
    g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    if (labelY !== null) floatText(g, T(label), x, labelY, 0.9, ring, 12 * u);
  }
  /** @type {Record<string, [string, string]>} */
  const CC_LOOK = {
    stun: ["STUNNED", "#b388ff"], knockup: ["KNOCKED UP", "#ffb35c"], charm: ["CHARMED", "#ff7fc8"],
    fear: ["FEARED", "#9a7bff"], taunt: ["TAUNTED", "#ff6b6b"], sleep: ["ASLEEP", "#9fb7ff"],
    suppress: ["SUPPRESSED", "#d36bff"], polymorph: ["POLYMORPHED", "#6bffb3"], root: ["ROOTED", "#7fd17f"],
    slow: ["SLOWED", "#6bc7ff"], silence: ["SILENCED", "#c9d6e2"],
  };
  // The badge words in the page's language, once the dictionary is in (English keys stay above).
  window.I18N.ready.then(() => { for (const v of Object.values(CC_LOOK)) v[0] = T(v[0]); });
  // How a champion under crowd control moves: the stunned clip, running when feared,
  // tossed into the air when knocked up. Roots, slows and silences don't change the pose.
  /** @param {string} kind @param {number} age @param {number} total @returns {SimAnim | null} */
  function ccPose(kind, age, total) {
    if (kind === "fear") return { role: "run", t: age, loop: true };
    if (kind === "root" || kind === "slow" || kind === "silence") return null;
    if (kind === "knockup") return { role: "knockup", t: age, loop: false, lift: Math.sin(Math.PI * Math.min(1, age / Math.max(0.2, total))) };
    return { role: "stunned", t: age, loop: true, lift: 0 };
  }
  // A badge over a head: what holds the champion and a bar for the time left.
  /** @param {CanvasRenderingContext2D} g @param {number} x @param {number} y @param {string} kind @param {number} left @param {number} total @param {number} u */
  function ccBadge(g, x, y, kind, left, total, u) {
    const [label, col] = CC_LOOK[kind] || CC_LOOK.stun;
    g.font = `600 ${11 * u}px "Geist Mono", ui-monospace, monospace`;
    const w = g.measureText(label).width + 12 * u, h = 17 * u;
    g.fillStyle = "rgba(10,12,18,.78)"; g.fillRect(x - w / 2, y - h, w, h);
    g.fillStyle = col; g.fillRect(x - w / 2, y - 3 * u, w * Math.max(0, Math.min(1, left / total)), 3 * u);
    g.textAlign = "center"; g.fillText(label, x, y - 6 * u);
  }

  // ---------- graphics quality ----------
  // The site setting graphics: auto (default), low or high. High always draws the top step below and Low the
  // bottom one. Auto starts where the device's GPU says (detectDevice), then follows the frame times it measures:
  // a step down when frames run slow, a step back up (more slowly, and less readily after each fall) when they
  // have room again. The steps, lightest last, in the order they give up quality:
  //   pixel ratio (2, 1.5, 1.25, 1), then fewer effect particles and no antialiasing or 2D extras (shadows,
  //   shield rings, grey fallen), then models drawn at 3/4 size and stretched, no 3D map, about 30 frames a second.
  // tier(): "high" (the top step), "low" (the bottom one) or "medium".
  /** @typedef {{dpr: number, aa: boolean, fx: number, extras: boolean, s3d: number, low: boolean}} QualityStep */
  /** @type {QualityStep[]} */
  const STEPS = [
    { dpr: 2, aa: true, fx: 1, extras: true, s3d: 1, low: false },
    { dpr: 1.5, aa: true, fx: 1, extras: true, s3d: 1, low: false },
    { dpr: 1.25, aa: true, fx: 1, extras: true, s3d: 1, low: false },
    { dpr: 1, aa: true, fx: 1, extras: true, s3d: 1, low: false },
    { dpr: 1, aa: false, fx: 0.5, extras: false, s3d: 1, low: false },
    { dpr: 1, aa: false, fx: 0.5, extras: false, s3d: 0.75, low: true },
  ];
  const LOWEST = STEPS.length - 1;
  /** @type {Record<string, number>} */
  const TIER_STEP = { high: 0, medium: 1, low: LOWEST };
  // At most this many pixels in each of the arena's layers (a full-screen Retina laptop would draw 5 million).
  const PIXEL_BUDGET = 2.4e6;
  const DEVICE = detectDevice();
  window.replayDevice = DEVICE;
  window.replayClassifyDevice = classifyDevice;
  const readQuality = () => { const v = siteSettings().graphics; return v === "low" || v === "high" ? v : "auto"; };
  let qualitySetting = readQuality(), autoStep = TIER_STEP[DEVICE.tier] ?? 1;
  const step = () => (qualitySetting === "auto" ? autoStep : TIER_STEP[qualitySetting]);
  const quality = () => STEPS[step()];
  const tier = () => (step() === 0 ? "high" : step() === LOWEST ? "low" : "medium");
  const lowQuality = () => quality().low;
  // Shadows under fighters, shield rings and the like (the 2D layer's extras).
  const extras = () => quality().extras;
  const pixelRatio = () => {
    const r = arena.getBoundingClientRect(), css = Math.max(1, r.width * (r.height || r.width * 9 / 16));
    return Math.max(1, Math.min(quality().dpr, window.devicePixelRatio || 1, Math.sqrt(PIXEL_BUDGET / css)));
  };
  const antialias = () => quality().aa;
  window.replayQuality = () => tier() + (qualitySetting === "auto" ? " (auto: step " + step() + ", " + DEVICE.gpu + ")" : "");
  // Auto: frame times over windows of about 1.5 s of playback. A step down when frames average slower than
  // about 45 a second; a step up after 6 s averaging faster than about 57 (on the lowest step, which draws
  // about 30, as fast as that allows) with the page's own work under 6 ms a frame. A fall straight after a
  // rise doubles the wait before the next rise, so a device on the edge settles instead of flickering.
  const SLOW_MS = 1000 / 45, FAST_MS = 1000 / 57, WORK_MS = 6;
  const fps = { since: 0, frames: 0, time: 0, work: 0, settle: 0, fastFor: 0, upWait: 6000, roseAt: -Infinity };
  /** @type {{fps: number, step: number}[]} */
  const speedLog = [];
  window.replaySpeed = () => ({ step: step(), log: speedLog.slice(-20), device: DEVICE });
  /** @param {number} now @param {number} ms @param {number} work */
  function watchSpeed(now, ms, work) {
    // A hidden tab, a seek or a change of step isn't slowness: those frames aren't counted. A very slow frame
    // counts as 250 ms (a device that draws a few frames a second is the one that most needs a lighter step).
    if (qualitySetting !== "auto" || now < fps.settle || now - loadedAt < 1500) return;
    // Models still loading (and their first draw) stall frames too.
    const M = window.Models3D;
    if (M && M.ok && M.pendingKeys.size) { fps.settle = now + 1000; fps.since = 0; fps.frames = 0; fps.time = 0; fps.work = 0; return; }
    if (!fps.since) fps.since = now;
    fps.frames++; fps.time += Math.min(ms, 250); fps.work += work;
    if (now - fps.since < 1500) return;
    const avg = fps.time / fps.frames, avgWork = fps.work / fps.frames;
    fps.since = 0; fps.frames = 0; fps.time = 0; fps.work = 0;
    speedLog.push({ fps: Math.round(1000 / avg), step: autoStep });
    if (avg > SLOW_MS) {
      fps.fastFor = 0;
      // A fall within 15 s of a rise: that step was too much, so wait twice as long before trying it again.
      if (autoStep < LOWEST) { autoStep++; if (now - fps.roseAt < 15000) fps.upWait = Math.min(120000, fps.upWait * 2); qualityChanged(now); }
      // Even the lightest step can't keep up: suggest the 2D replay (Performance mode).
      else if (avg > 1000 / 28) suggestLite();
    } else if (avg < (lowQuality() ? 1000 / 28 : FAST_MS) && avgWork < WORK_MS && autoStep > 0) {
      fps.fastFor += 1500;
      if (fps.fastFor >= fps.upWait) { autoStep--; fps.fastFor = 0; fps.roseAt = now; qualityChanged(now); }
    } else fps.fastFor = 0;
  }
  let loadedAt = 0;
  /** @param {number} [now] */
  function qualityChanged(now) {
    trackKey = "";
    // The first frames after a change (new canvas sizes) are slow for their own reasons.
    fps.settle = (now || performance.now()) + 700;
    const M = window.Models3D;
    if (M && M.ok) M.setDetail(antialias(), quality().fx);
  }
  // A small note over the arena, once a visit: this device can't draw the 3D replay smoothly.
  let liteHinted = false;
  function suggestLite() {
    // Only the 3D page (the 2D one is Performance mode already).
    if (liteHinted || !window.Models3D) return;
    liteHinted = true;
    const box = document.createElement("div");
    box.className = "lite-hint";
    box.setAttribute("role", "status");
    const p = document.createElement("span");
    p.textContent = T("The 3D replay is running slowly on this device. Performance mode draws the same fight in 2D.");
    const use = document.createElement("button");
    use.type = "button";
    use.textContent = T("Use Performance mode");
    use.addEventListener("click", () => {
      // On the site, the page around this one switches (and remembers it); on its own, open the 2D page.
      try { if (window.parent !== window) { window.parent.postMessage({ type: "deeparam-sim-lite" }, location.origin); return; } } catch (e) { /* not same-origin */ }
      location.href = "index.html" + location.search + location.hash;
    });
    const close = document.createElement("button");
    close.type = "button"; close.className = "lite-hint-x"; close.textContent = "\u00d7";
    close.setAttribute("aria-label", T("Close"));
    close.addEventListener("click", () => box.remove());
    box.append(p, use, close);
    const host = document.querySelector(".arena");
    if (host) host.append(box);
  }
  // Battery: on a laptop or phone running on a low battery (where the browser says), start a step lighter.
  try {
    const nav = /** @type {Navigator & {getBattery?: () => Promise<{charging: boolean, level: number}>}} */ (navigator);
    if (nav.getBattery) nav.getBattery().then((b) => {
      if (!b.charging && b.level <= 0.2 && autoStep < LOWEST - 1) { autoStep++; qualityChanged(); }
    }).catch(() => {});
  } catch (e) { /* no battery API */ }

  // What the device can draw, from the GPU's name where the browser shares it (Chrome and Edge give the
  // real one, Firefox a rounded one, Safari only "Apple GPU"), the CPU core count, memory (Chrome) and
  // screen. Unknown hardware gets medium; the frame-time check above still catches a slow one.
  function detectDevice() {
    const out = { tier: "medium", gpu: "unknown", why: "" };
    const nav = navigator, ua = nav.userAgent || "";
    const touch = (nav.maxTouchPoints || 0) > 0;
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch);
    const mac = /Macintosh/.test(ua) && !touch;
    const cores = nav.hardwareConcurrency || 0, memory = /** @type {Navigator & {deviceMemory?: number}} */ (nav).deviceMemory || 0;
    let gl = null, astc = false, software = false;
    try {
      const c = document.createElement("canvas");
      // A context that refuses software rendering: null here (with WebGL otherwise working) means no GPU.
      gl = c.getContext("webgl", { failIfMajorPerformanceCaveat: true, powerPreference: "high-performance" });
      if (!gl) {
        software = !!document.createElement("canvas").getContext("webgl");
        gl = null;
      }
      if (gl) {
        const info = gl.getExtension("WEBGL_debug_renderer_info");
        out.gpu = String((info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || "unknown");
        astc = !!gl.getExtension("WEBGL_compressed_texture_astc");
        const lose = gl.getExtension("WEBGL_lose_context");
        if (lose) lose.loseContext();
      }
    } catch (e) { /* no WebGL: the 2D view draws without it */ }
    return Object.assign(out, classifyDevice({ gpu: out.gpu, software, astc, mac, ios, touch, cores, memory }));
  }
  // The tier for what detectDevice found (kept apart so tests can feed it GPU names).
  /** @typedef {{gpu?: string, software?: boolean, astc?: boolean, mac?: boolean, ios?: boolean, touch?: boolean, cores?: number, memory?: number}} DeviceFacts */
  /** @param {DeviceFacts} facts @returns {{tier: string, why: string}} */
  function classifyDevice({ gpu, software, astc, mac, ios, touch, cores, memory }) {
    const g = String(gpu || "").toLowerCase();
    const set = (/** @type {string} */ t, /** @type {string} */ why) => ({ tier: t, why });
    if (software || /swiftshader|llvmpipe|softpipe|basic render|software/.test(g)) return set("low", "software rendering");
    // Safari rounds the core count down on iPhones, so cores only count elsewhere.
    if ((memory && memory <= 2) || (!ios && cores && cores <= 2)) return set("low", "little memory or few cores");
    // Phone and tablet GPUs. Older Adreno (5xx and below), Mali-T/G5x and PowerVR run 3D slowly.
    if (/adreno[^0-9]*([1-5]\d\d)\b/.test(g) || /mali-(t|g5)/.test(g) || /powervr/.test(g)) return set("low", "older phone GPU");
    if (/adreno|mali|immortalis|xclipse|apple gpu/.test(g) && (ios || touch)) return set("medium", "phone or tablet");
    // Desktop GPUs: a discrete card or Apple silicon draws everything at full size.
    if (/nvidia|geforce|rtx|gtx|quadro|radeon (rx|pro)|radeon\(tm\) rx|arc\(tm\) a|intel\(r\) arc/.test(g)) return set("high", "dedicated GPU");
    // Apple silicon: the Pro, Max and Ultra chips draw everything at full size. The base chips (most MacBooks)
    // share a laptop GPU with a 2x screen, four times the pixels, so they start a step lower, as does Safari,
    // which names none of them ("Apple GPU"); the frame-time check steps up a Mac that keeps up.
    if (/apple m\d+ (pro|max|ultra)/.test(g)) return set("high", "Apple silicon (Pro, Max or Ultra)");
    if (/apple m\d/.test(g) || (mac && /apple/.test(g) && astc)) return set("medium", "Apple silicon");
    // Intel HD Graphics 2000-5000 and GMA (2011-2014 laptops); HD 5xx/6xx and later are medium.
    if (/\bhd graphics( [2-5]\d{3})?\b(?! \d)|\bgma\b/.test(g) && /intel/.test(g)) return set("low", "older integrated GPU");
    if (/intel|radeon|amd|apple|mali|adreno/.test(g)) return set("medium", "integrated GPU");
    return set("medium", "GPU not shared by the browser");
  }
  onSettings(() => { const q = readQuality(); if (q !== qualitySetting) { qualitySetting = q; qualityChanged(); } });

  // ---------- drawing helpers ----------
  const arena = $("arena"), ctx = /** @type {CanvasRenderingContext2D} */ (arena.getContext("2d"));
  const overlayCanvas = $("arenaOverlay"), overlay = /** @type {CanvasRenderingContext2D} */ (overlayCanvas.getContext("2d"));
  const modelCanvas = $("arena3d");
  /** @param {string} champId */
  function iconRow(champId) { const c = byId.get(String(champId).toLowerCase()); return c ? c.row : -1; }
  // Without the icon atlas, icons load one by one from index.icon_base; until one arrives its
  // square stays blank.
  /** @type {Map<string, HTMLImageElement>} */
  const ddIcons = new Map();
  /** @param {number} row @param {number} col */
  function ddImage(row, col) {
    const c = index.champions[row], rel = c && c.icons && c.icons[col];
    if (!rel) return null;
    let im = ddIcons.get(rel);
    if (!im) {
      im = new Image(); im.crossOrigin = "anonymous";
      im.src = (index.icon_base || CDRAGON + "plugins/rcp-be-lol-game-data/global/default/") + rel;
      ddIcons.set(rel, im);
    }
    return im;
  }
  /** @param {number} row @param {number} col */
  function ddIcon(row, col) {
    const im = ddImage(row, col);
    return im && im.complete && im.naturalWidth ? im : null;
  }
  // An icon on its own canvas, drawn again once its icon finishes loading.
  /** @param {HTMLCanvasElement} c @param {number} row @param {number} col @param {number} size */
  function paintIcon(c, row, col, size) {
    const g = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
    drawIcon(g, row, col, 0, 0, size, false);
    const im = row >= 0 ? ddImage(row, col) : null;
    if (im && !(im.complete && im.naturalWidth))
      im.addEventListener("load", () => { g.clearRect(0, 0, size, size); drawIcon(g, row, col, 0, 0, size, false); }, { once: true });
  }
  /** @param {CanvasRenderingContext2D} g @param {number} row @param {number} col @param {number} x @param {number} y @param {number} size @param {boolean} round */
  function drawIcon(g, row, col, x, y, size, round) {
    g.save();
    if (round) { g.beginPath(); g.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2); g.clip(); }
    const single = row >= 0 ? ddIcon(row, col) : null;
    if (single) {
      g.drawImage(single, x, y, size, size);
    } else {
      g.fillStyle = "#262626"; g.fillRect(x, y, size, size);
    }
    g.restore();
  }
  // shieldFrac: shields as a share of max Health, drawn in white after the Health (the bar
  // shrinks to fit when Health plus shields is more than max Health).
  /** @param {CanvasRenderingContext2D} g @param {number} x @param {number} y @param {number} w @param {number} frac @param {string} color @param {number} [shieldFrac] */
  function hpBar(g, x, y, w, frac, color, shieldFrac) {
    g.fillStyle = "rgba(0,0,0,.6)"; g.fillRect(x - 1, y - 1, w + 2, 8);
    const sh = Math.max(0, shieldFrac || 0), hp = Math.max(0, Math.min(1, frac)), k = Math.max(1, hp + sh);
    g.fillStyle = color; g.fillRect(x, y, w * hp / k, 6);
    if (sh > 0) { g.fillStyle = "#eef3f8"; g.fillRect(x + w * hp / k, y, w * sh / k, 6); }
  }
  const ease = (/** @type {number} */ x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

  function resize() {
    const r = arena.getBoundingClientRect();
    const dpr = pixelRatio();
    // The page sets the arena's shape (taller on phones, the whole screen in full screen); 16:9 until it has one.
    const w = Math.round(r.width * dpr), h = Math.round((r.height || r.width * 9 / 16) * dpr);
    if (arena.width !== w || arena.height !== h) { arena.width = w; arena.height = h; overlayCanvas.width = w; overlayCanvas.height = h; }
    return dpr;
  }

  // Seats: you on the left, the enemy you're hitting in front, the rest of their team behind.
  /** @param {number} W @param {number} H @param {number} n */
  function seats(W, H, n) {
    const front = { x: W * 0.6, y: H * 0.55 };
    /** @type {SimXY[]} */
    const back = [];
    for (let i = 0; i < n; i++) {
      const a = (-0.6 + 1.2 * (n === 1 ? 0.5 : i / (n - 1)));
      back.push({ x: W * 0.8 + Math.cos(a) * W * 0.05, y: H * 0.55 + Math.sin(a) * H * 0.34 });
    }
    return { me: { x: W * 0.2, y: H * 0.55 }, front, back };
  }

  // How long a cast's animation holds: its clips' length once the model is loaded (a channel
  // or a multi-part ability runs longer), at least 1.1 s, and never past the next cast.
  /** @param {string} key @param {{t: number, s: string, n?: number, a?: number, l?: number, next?: number}} cast */
  function castWindow(key, cast) {
    const M = window.Models3D && window.Models3D.ok ? window.Models3D : null;
    const len = M ? M.castLength(key, cast.s, cast.n) : 0;
    // A channel holds the pose for its whole lock.
    const hold = (cast.a || 0) + (cast.l || 0);
    return Math.min(Math.max(1.1, len, hold), Math.max(3, hold), (cast.next || Infinity) - cast.t);
  }
  // How far a dash or blink has carried its caster toward the target, 0 to 1, at age k seconds
  // into the cast: a dash slides out and back, a blink jumps there and back.
  /** @param {string | null} move @param {number} k */
  function travel(move, k) {
    if (!move || k < 0 || k > 1.1) return 0;
    if (move === "blink") return k < 0.85 ? 0.72 : 0;
    const out = Math.min(1, k / 0.22), back = k > 0.7 ? Math.min(1, (k - 0.7) / 0.35) : 0;
    return 0.62 * (ease(out) - ease(back));
  }
  // Which animation each model plays at time t, worked out from the timeline so
  // scrubbing shows the same pose as playing.
  // free: past the part of the cast or attack that roots its caster (wind-up and channel), so a
  // champion who walks off plays its run instead of sliding in the rest of the clip.
  /** @param {number} time @param {SimFrameState} s @returns {SimAnim} */
  function myAnim(time, s) {
    if (s.dead) return { role: "death", t: time - /** @type {SimEvSelf} */ (fight.death).t, loop: false };
    /** @type {SimEvCast | null} */
    let cast = null;
    for (const c of fight.casts) { if (c.t > time) break; cast = c; }
    if (cast && time - cast.t < castWindow("me", cast))
      return { role: cast.s, t: time - cast.t, loop: false, n: cast.n, free: time - cast.t > (cast.a || 0.25) + (cast.l || 0) + 0.1 };
    if (s.cc) {
      const c = s.ccOn;
      return (c && ccPose(c.x, time - c.t, c.a - c.t)) || { role: "stunned", t: time, loop: true };
    }
    // An attack's animation starts with its wind-up (and, for a ranged attack, the missile's flight)
    // before the hit lands. Attacks alternate between the model's attack clips, and when they come
    // faster than a clip lasts the clip plays faster to fit, as the game scales attack animations.
    /** @type {SimEvAttack | null} */
    let atk = null;
    for (const a of fight.attacks) { if (a.start > time) break; atk = a; }
    if (atk) {
      const role = atk.f ? "crit" : "attack", age = time - atk.start;
      const M = window.Models3D && window.Models3D.ok ? window.Models3D : null;
      const len = (M && M.castLength("me", role, atk.n)) || (atk.a || 0.3) + 0.45;
      const fit = Math.min(len, atk.span);
      if (age < fit) return { role, t: age * (len / fit), loop: false, n: atk.n, free: age > (atk.a || 0.3) + atk.fly + 0.1 };
    }
    // A kill: a laugh, taunt or joke (in turn) while the next enemy comes; walking cuts it short.
    /** @type {SimEvKill | null} */
    let kill = null;
    let kn = 0;
    for (const k of fight.kills) { if (k.t > time) break; kill = k; kn++; }
    if (kill && time - kill.t > CHEER_DELAY && time - kill.t < CHEER_DELAY + CHEER_FOR) {
      const cheer = CHEERS[(kn - 1) % CHEERS.length];
      return { role: cheer, t: time - kill.t - CHEER_DELAY, loop: false, free: true };
    }
    return { role: "idle", t: time, loop: true };
  }
  // Enemies attack while you're within their reach (the same test as the red line to you) and
  // alive, about once every ENEMY_ATTACK seconds; otherwise they stand (or run after you).
  const ENEMY_ATTACK = 1.25, DEAD_FOR = 2;
  // Celebrating a kill (after the target falls) and a new enemy's arrival pose, in seconds.
  const CHEERS = ["laugh", "taunt", "joke"], CHEER_DELAY = 0.35, CHEER_FOR = 2.2, ARRIVE_FOR = 1.6;
  /** @param {number} time @param {SimEnemyState} en @param {SimWorld | null} world @returns {SimAnim} */
  function enemyAnim(time, en, world) {
    if (en.died !== null) return { role: "death", t: time - en.died, loop: false };
    // Your champion is down: the enemies who are still standing dance.
    // laughing first, then dancing.
    if (fight.death && time >= fight.death.t + 0.4) {
      const k = time - fight.death.t - 0.4;
      return k < CHEER_FOR ? { role: "laugh", t: k, loop: false } : { role: "dance", t: k - CHEER_FOR, loop: true };
    }
    const held = enemyCc(en.uid, time);
    const pose = held && ccPose(held.x, time - held.t, held.a - held.t);
    if (pose) return pose;
    const cast = enemyCastAt(en.uid, time);
    if (cast) return { role: cast.s, t: time - cast.t, loop: false, n: cast.n, free: time - cast.t > (cast.a || 0.25) + 0.1 };
    // A later enemy arrives with its respawn pose (walking in plays the run instead).
    if (en.born > 0.05 && time - en.born < ARRIVE_FOR) return { role: "respawn", t: time - en.born, loop: false, free: true };
    if (held && held.x === "root") return { role: "idle", t: time, loop: true };
    if (time < fight.engage || (fight.death && time >= fight.death.t)) return { role: "idle", t: time + en.uid * 0.7, loop: true, chase: true };
    if (world) {
      const w = world.m.get(en.uid), sp = fight.spawns.get(en.uid);
      if (!w || Math.hypot(w.x - world.me.x, w.y - world.me.y) > ((sp && sp.a) || 550) + 130) return { role: "idle", t: time, loop: true, chase: true };
    }
    const since = time - fight.engage + ((en.uid * 0.37) % ENEMY_ATTACK), k = Math.floor(since / ENEMY_ATTACK), age = since - k * ENEMY_ATTACK;
    const M = window.Models3D && window.Models3D.ok ? window.Models3D : null;
    const len = (M && M.castLength("e" + en.uid, "attack", k)) || ENEMY_ATTACK, rate = Math.max(1, len / ENEMY_ATTACK);
    if (age * rate >= len) return { role: "idle", t: time, loop: true, chase: true };
    return { role: "attack", t: age * rate, loop: false, n: k, chase: true, free: age > 0.4 };
  }

  // A champion's in-game hitbox radius (game units): 65 for most, 55 to 80 for some.
  const hitboxOf = (/** @type {string} */ id) => (byId.get(String(id).toLowerCase()) || /** @type {Partial<SimIndexChampion>} */ ({})).radius || 65;
  // A soft pool of light in the team's colour under a model, so it stands out from the floor.
  /** @param {CanvasRenderingContext2D} g @param {number} x @param {number} y @param {number} rx @param {string} rgb */
  function footShadow(g, x, y, rx, rgb) {
    if (!extras()) return;
    g.save();
    g.translate(x, y); g.scale(1, FLOOR_TILT);
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, rx);
    grd.addColorStop(0, `rgba(${rgb},.22)`); grd.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = grd; g.beginPath(); g.arc(0, 0, rx, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  // The ground under the fight: the Howling Abyss itself with the 3D models (drawn under the arena's 2D layer, which
  // stays clear), otherwise a plain, dark lane. view is null for a trace without positions. Returns whether the map
  // is drawn.
  /** @param {SimView | null} view @param {number} W @param {number} H @param {number} dpr @param {number} u */
  function drawGround(view, W, H, dpr, u) {
    const g = ctx;
    // Ground: with the 3D models, the Howling Abyss itself (drawn under this layer, which stays clear);
    // otherwise a plain, dark lane, kept quiet so champions and ability effects stand out.
    g.setTransform(1, 0, 0, 1, 0, 0);
    const M3 = window.Models3D && window.Models3D.ok ? window.Models3D : null;
    // The 3D layers look through the same camera (a trace without positions: the default view).
    if (M3) M3.setView(view ? view.cam : { x: 0, y: 0, d: GCAM.zoomDefault, W, H });
    // Low graphics (set, or picked automatically on a slow device) keeps the plain lane.
    const onMap = !!(view && M3 && !lowQuality() && !mapOff && M3.drawGround(W, H));
    if (onMap) {
      g.clearRect(0, 0, W, H);
      // A dark band along the top keeps the HUD readable over the snow.
      const band = g.createLinearGradient(0, 0, 0, 72 * dpr);
      band.addColorStop(0, "rgba(9,16,23,.82)"); band.addColorStop(1, "rgba(9,16,23,0)");
      g.fillStyle = band; g.fillRect(0, 0, W, 72 * dpr);
    } else {
      if (M3) M3.clearGround();
      g.fillStyle = "#091017"; g.fillRect(0, 0, W, H);
      // The lane's edges run straight across the screen (the camera has no yaw).
      const top = view ? view.proj({ x: view.cx, y: -LANE }).y : H * 0.18, bottom = view ? view.proj({ x: view.cx, y: LANE }).y : H * 0.92;
      const lane = g.createLinearGradient(0, top, 0, bottom);
      lane.addColorStop(0, "#111b25"); lane.addColorStop(0.5, "#15212c"); lane.addColorStop(1, "#111b25");
      g.fillStyle = lane; g.fillRect(0, top, W, bottom - top);
      // Faint marks across the lane every 250 units scroll with the view, so you can see the fight move.
      g.strokeStyle = "rgba(143,211,255,.045)"; g.lineWidth = 1.5 * u;
      g.beginPath();
      if (view) {
        // Each mark from the lane's far edge to its near edge, through the camera (they lean with the perspective).
        const a = view.unproj(0, top).x, b = view.unproj(W, top).x;
        for (let x = Math.floor(a / 250) * 250; x <= b; x += 250) {
          const p = view.proj({ x, y: -LANE }), q = view.proj({ x, y: LANE });
          g.moveTo(p.x, p.y); g.lineTo(q.x, q.y);
        }
      } else for (let x = 0; x < W + 80 * u; x += 80 * u) { g.moveTo(x, top); g.lineTo(x, bottom); }
      g.stroke();
      g.strokeStyle = "rgba(143,211,255,.16)"; g.lineWidth = 2 * u;
      g.beginPath(); g.moveTo(0, top); g.lineTo(W, top); g.moveTo(0, bottom); g.lineTo(W, bottom); g.stroke();
    }

    return onMap;
  }

  /** @param {number} time @param {number} dt @returns {SimFrameState} */
  function drawArena(time, dt) {
    const dpr = resize();
    // Scale: bigger shapes on narrow screens so portraits stay readable on a phone.
    const W = arena.width, H = arena.height, u = W / dpr < 600 ? W / 760 : W / 1280;
    const s = stateAt(time);
    const world = fight.positional ? worldAt(fight, time, scratch[0]) : null;
    // view is null exactly when world is (a trace without positions), and only read with it.
    const view = world ? camera(W, H, world, s.focus, dt, playing ? speed : 1) : /** @type {ReturnType<typeof camera>} */ (/** @type {unknown} */ (null));
    curView = view;
    const scr = (/** @type {SimXY} */ p) => view.proj(p);
    const onMap = drawGround(view, W, H, dpr, u);
    const g = ctx;

    // The fallen stay ~2 s so a 3D model can play its death and fade (a portrait goes after 0.8 s).
    let alive = [...s.enemies.values()].filter((e) => e.died === null || time - e.died < DEAD_FOR);
    const others = alive.filter((e) => e.uid !== s.focus).sort((a, b) => a.uid - b.uid);
    const st = world ? { me: scr(world.me), front: scr(world.me), back: /** @type {SimXY[]} */ ([]) } : seats(W, H, Math.max(1, others.length));
    const target = (/** @type {SimEnemyState} */ en) => (en.uid === s.focus ? st.front : st.back[others.indexOf(en)] || st.back[0]);
    for (const en of alive) {
      let d = shown.get(en.uid);
      if (world) {
        // Real positions: exactly where the simulation put them (a fallen enemy stays where it fell).
        const w = world.m.get(en.uid);
        if (w) { const p = scr(w); if (!d) { d = /** @type {{x: number, y: number}} */ ({}); shown.set(en.uid, d); } d.x = p.x; d.y = p.y; d.wx = w.x; d.wy = w.y; }
        else if (d && d.wx !== undefined) { const p = scr({ x: d.wx, y: /** @type {number} */ (d.wy) }); d.x = p.x; d.y = p.y; }
        continue;  // not drawn until it has a place on the map
      }
      const want = target(en);
      if (!d || dt <= 0 || dt > 0.5) { d = { x: want.x, y: want.y }; shown.set(en.uid, d); }
      else { const k = 1 - Math.exp(-dt * 8); d.x += (want.x - d.x) * k; d.y += (want.y - d.y) * k; }
    }
    if (world) alive = alive.filter((en) => shown.has(en.uid));
    const posOf = (/** @type {number} */ uid) => shown.get(uid) || st.front;
    const R = 46 * u;          // your portrait radius
    const r = 34 * u;          // enemy portrait radius

    // Melee attacks lunge a portrait forward (a 3D model plays its attack clip instead).
    const M = window.Models3D && window.Models3D.ok ? window.Models3D : null;
    const myModel = !!(M && M.actors.has("me"));
    let lunge = 0;
    if (!trace.ranged && !myModel)
      for (const a of fight.attacks) {
        const age = time - a.t;
        if (age < -0.15) break;
        if (age < 0.15) lunge = Math.max(lunge, 1 - Math.abs(age) / 0.15);
      }

    // With the 3D models, abilities (and attacks, passives, toggles, Poros) the champion has effects for are
    // drawn with them (effects3d.js) instead of these shapes; fx collects this frame's for M.frame.
    const FX = world && M && M.effects;
    /** @type {SimVfxPart[]} */
    const fx = [];
    // On the 3D map, the health relics glow at the lane's edges, where the Howling Abyss has them
    // (the fight doesn't pick them up; they're part of the scenery).
    if (onMap && FX && FX.has("map", "Relic"))
      for (const at of RELICS) fx.push({ champ: "map", slot: "Relic", role: "area", t: 3 + time, at: scr(at), dur: 1e6, h: 0 });
    // Poro Charge (Poro Stampede): each wave is a row of Poros running down the lane.
    // With the 3D models and the stampede's own effects, each Poro is the game's (effects3d.js).
    const poroFx = FX && FX.has("mayhem", "PoroCharge");
    for (const w of fight.poros) {
      if (!w.from || !world) continue;
      const dx = w.ax - w.from.x, dy = w.ay - w.from.y, len = Math.hypot(dx, dy) || 1;
      const since = time - w.t, travel = len / PORO_SPEED;
      if (poroFx) {
        if (since < 0 || since > travel + 2) continue;
        const ux = dx / len, uy = dy / len, n = 5, dir = screenDir(scr(w.from), { x: ux, y: uy });
        for (let i = 0; i < n; i++) {
          const off = (i + 0.5 - n / 2) * (PORO_WIDTH / n);
          const a = { x: w.from.x - uy * off, y: w.from.y + ux * off }, b = { x: a.x + ux * len, y: a.y + uy * len };
          fx.push({ champ: "mayhem", slot: "PoroCharge", role: "missile", t: since - i * 0.04, from: scr(a), to: scr(b), dur: travel, dir, h: 0 });
        }
        fx.push({ champ: "mayhem", slot: "PoroCharge", role: "cast", t: since, at: scr(w.from), dir, dur: 0.6, h: 0 });
        continue;
      }
      if (since < 0 || since > travel + 0.3) continue;
      const ux = dx / len, uy = dy / len, d = Math.min(len, since * PORO_SPEED);
      g.globalAlpha = since > travel ? 1 - (since - travel) / 0.3 : 1;
      const rad = Math.max(10 * u, 70 * view.kAt(w.from)), n = 5;
      for (let i = 0; i < n; i++) {
        const off = (i + 0.5 - n / 2) * (PORO_WIDTH / n);
        const p = scr({ x: w.from.x + ux * d - uy * off, y: w.from.y + uy * d + ux * off });
        const hop = Math.abs(Math.sin(since * 12 + i * 1.9)) * 8 * u;
        g.save();
        g.beginPath(); g.arc(p.x, p.y - hop, rad, 0, Math.PI * 2); g.closePath();
        if (poroImg && extras()) { g.clip(); g.drawImage(poroImg, p.x - rad, p.y - hop - rad, rad * 2, rad * 2); }
        else { g.fillStyle = "#f2f6fb"; g.fill(); }
        g.restore();
        g.strokeStyle = "#fff"; g.lineWidth = 2 * u;
        g.beginPath(); g.arc(p.x, p.y - hop, rad, 0, Math.PI * 2); g.stroke();
      }
      g.globalAlpha = 1;
    }

    // Toggles (Singed Q, Karthus E, Amumu W, Anivia R): a slowly turning ring while switched on,
    // around you or, for one placed on a target, around it.
    /** @type {Map<string, SimEvToggle>} */
    const toggleOn = new Map();
    if (!s.dead) for (const e of fight.toggles) { if (e.t > time) break; if (e.f) toggleOn.set(e.s, e); else toggleOn.delete(e.s); }
    for (const [slot, e] of toggleOn) {
      const at = e.u !== undefined ? posOf(e.u) : st.me;
      const roles = FX && FX.has(champ.id, slot) && FX.roles(champ.id, slot);
      const part = roles && /** @type {SimVfxRole[]} */ (["buff", "area", "cast"]).find((k) => roles[k]);
      if (part) { fx.push({ champ: champ.id, slot, role: part, t: time - e.t, at, dur: time - e.t + 1, h: 0, on: e.u !== undefined ? e.u : -1 }); continue; }
      const rad = world ? Math.max(20 * u, (e.a || 300) * kAt(at)) : (e.u !== undefined ? 50 : 70) * u;
      const col = SLOT_COLORS[slot] || "#fff";
      g.save();
      g.fillStyle = col; g.strokeStyle = col;
      g.globalAlpha = 0.1 + 0.04 * Math.sin(time * 4); g.beginPath(); g.ellipse(at.x, at.y, rad, rad * FLOOR_TILT, 0, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 0.55; g.lineWidth = 2.5 * u; g.setLineDash([10 * u, 8 * u]); g.lineDashOffset = -time * 30 * u;
      g.beginPath(); g.ellipse(at.x, at.y, rad, rad * FLOOR_TILT, 0, 0, Math.PI * 2); g.stroke();
      g.restore();
    }

    // Ability casts (the wind-up and channel rings stay with effects).
    for (const c of fight.casts) {
      const fxOn = !!(FX && c.from && FX.has(champ.id, c.s));
      if (fxOn) castEffects(fx, FX, c, time, scr, posOf);
      const age = time - c.land - (world ? c.fl || 0 : 0);  // since it landed
      const life = c.life || 0.6;
      if (time < c.t || (age > life && !(c.l && time < c.land + c.l))) continue;
      const col = SLOT_COLORS[c.s] || "#fff";
      const to = c.u !== undefined && c.u >= 0 ? posOf(c.u) : st.front;
      const miss = !c.f;
      if (time < c.land) {
        // Wind-up ring around you.
        const p = (time - c.t) / Math.max(0.05, c.a || 0.05);
        g.strokeStyle = col; g.lineWidth = 4 * u;
        g.beginPath(); g.arc(st.me.x, st.me.y, R + 10 * u, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); g.stroke();
      } else if (c.l && time < c.land + c.l) {
        // Channel: the ring empties while it holds you in place.
        const p = 1 - (time - c.land) / c.l;
        g.strokeStyle = col; g.lineWidth = 4 * u; g.setLineDash([6 * u, 5 * u]);
        g.beginPath(); g.arc(st.me.x, st.me.y, R + 10 * u, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); g.stroke();
        g.setLineDash([]);
      }
      if (age > life) continue;
      const fly = 0.2;
      if (fxOn) {
        // drawn in 3D
      } else if (world && c.from && ["line", "circle", "cone", "self"].includes(c.x)) {
        drawShape(g, c, time, col, scr, u);
      } else if (c.x === "aoe") {
        if (age > -0.1) {
          const p = ease((age + 0.1) / 0.5);
          g.strokeStyle = col; g.globalAlpha = 1 - p * 0.9; g.lineWidth = 6 * u;
          g.beginPath(); g.arc(miss ? to.x + 40 * u : to.x, to.y, (40 + 150 * p) * u, 0, Math.PI * 2); g.stroke();
          g.fillStyle = col; g.globalAlpha = 0.18 * (1 - p);
          g.beginPath(); g.arc(miss ? to.x + 40 * u : to.x, to.y, (40 + 150 * p) * u, 0, Math.PI * 2); g.fill();
          g.globalAlpha = 1;
        }
      } else if (c.x === "line") {
        if (age > -fly && age < 0.35) {
          const p = Math.min(1, (age + fly) / fly);
          const ty = miss ? to.y - 70 * u : to.y;
          const ex = st.me.x + (W * 1.05 - st.me.x) * p, ey = st.me.y + (ty - st.me.y) * ((ex - st.me.x) / (to.x - st.me.x || 1));
          g.strokeStyle = col; g.lineCap = "round";
          g.globalAlpha = age > 0 ? Math.max(0, 1 - age / 0.35) : 1;
          g.lineWidth = 14 * u; g.beginPath(); g.moveTo(st.me.x, st.me.y); g.lineTo(ex, ey); g.stroke();
          g.globalAlpha *= 0.5; g.lineWidth = 30 * u; g.stroke();
          g.globalAlpha = 1;
        }
      } else if (age > -fly && age < 0.3) {
        if (age < 0) {
          const p = 1 + age / fly;
          const ty = miss ? to.y - 80 * u : to.y;
          const x = st.me.x + (to.x - st.me.x) * p, y = st.me.y + (ty - st.me.y) * p;
          g.fillStyle = col; g.beginPath(); g.arc(x, y, 11 * u, 0, Math.PI * 2); g.fill();
          g.globalAlpha = 0.35; g.beginPath(); g.arc(x - (to.x - st.me.x) * 0.04, y, 18 * u, 0, Math.PI * 2); g.fill();
          g.globalAlpha = 1;
        } else if (!miss) {
          g.strokeStyle = col; g.globalAlpha = 1 - age / 0.3; g.lineWidth = 5 * u;
          g.beginPath(); g.arc(to.x, to.y, r + age * 120 * u, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1;
        }
      }
      if (miss && age > 0 && age < 0.6) floatText(overlay, T("MISS"), to.x, to.y - r - 30 * u - age * 40 * u, 1 - age / 0.6, "#c9d6e2", 18 * u);
    }

    // Who is hurting you: a faint line from each enemy whose reach you're inside.
    if (world && time > fight.engage && !s.dead && extras()) {
      g.strokeStyle = "rgba(240,96,90,.22)"; g.lineWidth = 2 * u;
      for (const en of alive) {
        if (en.died !== null) continue;
        const w = world.m.get(en.uid), sp = fight.spawns.get(en.uid);
        if (!w || !sp) continue;
        if (Math.hypot(w.x - world.me.x, w.y - world.me.y) > (sp.a || 550) + 130) continue;
        const p = posOf(en.uid);
        g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(st.me.x, st.me.y); g.stroke();
      }
    }

    // Fighters: 3D models when they're loaded (models3d.js), otherwise portraits.
    const lungeTo = posOf(s.focus);
    let meX = st.me.x + (lungeTo.x - st.me.x) * (world ? 0.12 : 0.25) * lunge, meY = st.me.y + (world ? (lungeTo.y - st.me.y) * 0.12 * lunge : 0);
    // Dashes and blinks carry your model toward your target.
    // A later cast doesn't cancel the move (Zed's E right after his R stays at the target).
    let myCast = null, myTravel = 0;
    for (const c of fight.casts) {
      if (c.t > time || world) break;  // with positions, dashes are already in where you stand
      const m = s.dead ? 0 : travel(moveOf(champ.id, c.s), time - c.t);
      if (m > myTravel) { myTravel = m; myCast = c; }
    }
    const myMove = myCast ? moveOf(champ.id, myCast.s) : null;
    if (myTravel > 0) {
      const to = posOf(s.focus);
      meX = st.me.x + (to.x - st.me.x) * Math.max(myTravel, 0.25 * lunge);
      meY = st.me.y + (to.y - st.me.y) * myTravel;
    }
    /** @type {{k: number, a: SimXY, b: SimXY, once?: boolean}[]} */
    const blinks = [];
    if (myMove === "blink" && myCast) blinks.push({ k: time - myCast.t, a: st.me, b: { x: meX, y: meY } });
    if (world)  // a blink: a flash where you left and where you landed
      for (const c of fight.casts) {
        if (c.t > time) break;
        if (time - c.land > 0.3 || moveOf(champ.id, c.s) !== "blink") continue;
        blinks.push({ k: time - c.land, a: scr(worldAt(fight, c.t).me), b: scr(/** @type {SimXY} */ (c.from)), once: true });
      }
    // An enemy's dash or blink carries it toward you and back (the fight's positions don't move it).
    /** @param {SimEnemyState} en @param {SimXY} p */
    const dashedTo = (en, p) => {
      const ec = en.died === null ? enemyCastAt(en.uid, time) : null;
      if (!ec) return null;
      const em = moveOf(en.champ, ec.s);
      const et = em ? travel(em, time - ec.t) : 0;
      return et > 0 ? { x: p.x + (st.me.x - p.x) * et, y: p.y + (st.me.y - p.y) * et, blink: em === "blink", k: time - ec.t } : null;
    };
    const summonsNow = view ? summonsAt(time, world, scr, { x: meX, y: meY }) : [];
    /** @type {Record<string, SimPoint>} */
    let heads = {};
    if (M) {
      const look = (/** @type {SimXY} */ a, /** @type {SimXY} */ b) => ({ x: b.x - a.x, y: b.y - a.y });
      // Who is on the move (game units a second), to play their run while they walk.
      // Like view, read only when world is set.
      const before = world ? worldAt(fight, time - 0.15, scratch[1]) : /** @type {SimWorld} */ (/** @type {unknown} */ (world));
      const after = world ? worldAt(fight, time + 0.15, scratch[2]) : /** @type {SimWorld} */ (/** @type {unknown} */ (world));
      /** @param {SimXY | undefined} a @param {SimXY | undefined} b */
      const velocity = (a, b) => (a && b ? { x: (b.x - a.x) / 0.3, y: (b.y - a.y) / 0.3 } : null);
      // Walking plays the run, sped up or slowed to the pace (the clips are made for about 345 u/s).
      // A cast or attack holds its pose through its wind-up, then gives way to the run; a dash
      // (much faster than any walk) keeps the cast's pose.
      /** @param {SimXY | null | false | undefined} v */
      const pace = (v) => (v ? Math.hypot(v.x, v.y) : 0);
      /** @param {{role: string, free?: boolean}} anim @param {SimXY | null | false | undefined} v */
      const runs = (anim, v) => { const k = pace(v); return k > 60 && (anim.role === "idle" || (anim.free && k < 1000)); };
      // Well above a walk (a speed burst), the haste run where the model has one.
      /** @param {SimXY | null | false | undefined} v @returns {SimAnim} */
      const runPose = (v) => pace(v) > 480
        ? { role: "haste", t: time, loop: true, rate: Math.min(2, Math.max(0.5, pace(v) / 480)) }
        : { role: "run", t: time, loop: true, rate: Math.min(2, Math.max(0.5, pace(v) / 345)) };
      // After the engage, idle is the plain loop (no idle variations in the middle of a fight).
      /** @param {SimAnim} a @returns {SimAnim} */
      const calm = (a) => (a.role === "idle" ? { ...a, rate: 1, base: time >= fight.engage } : a);
      const mine = myAnim(time, s), myV = world && velocity(before.me, after.me);
      const myRun = !s.dead && runs(mine, myV);
      const myVeil = s.dead ? null : veilAt(-1, time);
      /** @type {(SimFighter & {lift?: number})[]} */
      const fighters = [{ key: "me", champ: champ.id, x: meX, y: meY, face: 1, alpha: myVeil ? VEIL_LOOK[myVeil][2] : 1,
        dir: myRun && myV ? screenDir({ x: meX, y: meY }, myV) : world && s.focus >= 0 ? look(st.me, posOf(s.focus)) : null,
        ...(myRun ? runPose(myV) : calm(mine)) }];
      for (const en of alive) {
        let p = posOf(en.uid);
        const q = dashedTo(en, p);
        if (q) {
          if (q.blink) blinks.push({ k: q.k, a: p, b: q });
          p = q;
        }
        const anim = enemyAnim(time, en, world), v = world && en.died === null && velocity(before.m.get(en.uid), after.m.get(en.uid));
        const run = en.died === null && runs(anim, v);
        // The fallen fade out over the last part of their stay.
        const gone = en.died === null ? 0 : time - en.died;
        const ev = en.died === null ? veilAt(en.uid, time) : null;
        fighters.push({ key: "e" + en.uid, champ: en.champ, x: p.x, y: p.y, face: -1,
          dir: run && v ? screenDir(p, v) : world ? look(p, st.me) : null,
          alpha: Math.max(0, Math.min(1, (DEAD_FOR - gone) / 0.6)) * (ev ? VEIL_LOOK[ev][2] : 1),
          ...(run ? runPose(v) : calm(anim)) });
      }
      for (const q of summonsNow) {
        const v = world && q.role === "idle" && velocity(before.m.get(q.s.u), after.m.get(q.s.u));
        const run = runs({ role: q.role }, v);
        fighters.push({ key: "s" + q.s.u, champ: "summon:" + q.s.x, x: q.p.x, y: q.p.y, face: 1, alpha: q.alpha,
          dir: run && v ? screenDir(q.p, v) : world && s.focus >= 0 ? look(q.p, posOf(s.focus)) : null,
          ...(run ? runPose(v) : { role: q.role, t: q.t, loop: q.role === "idle" }) });
      }
      // Knocked up into the air: raised off the floor (the model's spot on the floor stays where it was hit).
      for (const f of fighters) if (f.lift) f.up = f.lift * 100;
      if (FX) moreEffects(fx, FX, time, s, posOf, { x: meX, y: meY }, alive);
      endWithDeaths(fx, time, s);
      heads = M.frame(fighters, W, H, quality().s3d, fx);
      // Keep the bars and badges above heads clear of the HUD along the top.
      for (const k in heads) heads[k].y = Math.max(heads[k].y, 56 * dpr);
    }
    const og = overlay;
    og.setTransform(1, 0, 0, 1, 0, 0);
    og.clearRect(0, 0, W, H);
    // Blinks: a flash where the caster leaves and where they land, and again on the way back.
    for (const b of blinks) {
      /** @type {[number, SimXY, SimXY][]} */
      const flashes = b.once ? [[b.k, b.a, b.b]] : [[b.k, b.a, b.b], [b.k - 0.85, b.b, b.a]];
      for (const [age, from, to] of flashes) {
        if (age < 0 || age > 0.3) continue;
        og.globalAlpha = 1 - age / 0.3; og.strokeStyle = "#e9f3ff"; og.lineWidth = 2.5 * u;
        for (const p of [from, to]) { og.beginPath(); og.ellipse(p.x, p.y, (18 + age * 90) * u, (7 + age * 35) * u, 0, 0, Math.PI * 2); og.stroke(); }
      }
    }
    og.globalAlpha = 1;

    // Your ranged attacks: the missile leaves after the wind-up and lands as the hit does, at
    // about half the models' height (chest to chest).
    const atkFx = FX && FX.has(champ.id, "attack") ? FX.roles(champ.id, "attack") : null;
    if (trace.ranged && !s.dead && !(atkFx && atkFx.missile)) {
      /** @param {number} x @param {number} y @param {SimPoint | undefined} head */
      const mid = (x, y, head) => (head ? y + (head.y - y) * 0.45 : y);
      for (const a of fight.attacks) {
        const age = time - a.t;
        if (age < -0.6) break;  // the longest flight
        if (age >= 0 || age < -a.fly) continue;
        const to = posOf(a.u), p = 1 + age / a.fly;
        const y0 = mid(meX, meY, heads.me), y1 = mid(to.x, to.y, heads["e" + a.u]);
        const x = meX + (to.x - meX) * p, y = y0 + (y1 - y0) * p;
        og.fillStyle = a.f ? "#ffd36b" : "#e9f3ff";
        og.beginPath(); og.arc(x, y, (a.f ? 7 : 4.5) * u, 0, Math.PI * 2); og.fill();
      }
    }

    // Enemies. numTop: where damage numbers start over each enemy, above its badge and cast icon.
    const numTop = new Map();
    for (const en of alive) {
      const p = dashedTo(en, posOf(en.uid)) || posOf(en.uid);
      const born = ease((time - en.born) / 0.3);
      const fade = en.died !== null ? 1 - (time - en.died) / 0.8 : 1;
      const rr = r * (en.uid === s.focus ? 1.15 : 0.9);
      const d = /** @type {{x: number, y: number, hp: number}} */ (shown.get(en.uid));  // every enemy still shown has one
      d.hp = d.hp === undefined || dt <= 0 || dt > 0.5 ? en.hp : d.hp + (en.hp - d.hp) * (1 - Math.exp(-dt * 12));
      const head = heads["e" + en.uid];
      if (!head && en.died !== null && time - en.died >= 0.8) continue;
      const held = en.died === null ? enemyCc(en.uid, time) : null;
      const cast = en.died === null ? enemyCastAt(en.uid, time) : null;
      const above = head ? head.y - 10 * u : p.y - rr - 20 * u;  // the badge's bottom edge
      numTop.set(en.uid, above - (cast && time - cast.t < 1.1 ? 58 : held ? 23 : 10) * u);
      if (cast) {
        const age = time - cast.t, ic = 44 * u;
        const top = head ? head.y - 14 * u : p.y - rr - 18 * u;
        og.globalAlpha = Math.max(0, Math.min(1, (1.1 - age) / 0.3));
        drawIcon(og, iconRow(en.champ), SLOT_COL[cast.s], (head ? head.x : p.x) - ic / 2, top - ic, ic, false);
        og.strokeStyle = SLOT_COLORS[cast.s]; og.lineWidth = 2 * u;
        og.strokeRect((head ? head.x : p.x) - ic / 2, top - ic, ic, ic);
        og.globalAlpha = 1;
        // The ability flying at you.
        const fly = (age - 0.15) / 0.35;
        if (fly > 0 && fly < 1.4) {
          const tx = meX, ty = meY - R * 0.6, k = Math.min(1, fly);
          const x0 = p.x, y0 = p.y - rr * 0.6, x1 = x0 + (tx - x0) * k, y1 = y0 + (ty - y0) * k;
          g.globalAlpha = Math.max(0, 1 - Math.max(0, fly - 1) / 0.4) * 0.9;
          g.strokeStyle = SLOT_COLORS[cast.s]; g.lineWidth = (cast.s === "R" ? 7 : 4) * u; g.lineCap = "round";
          g.beginPath(); g.moveTo(x0 + (x1 - x0) * Math.max(0, k - 0.35) / k, y0 + (y1 - y0) * Math.max(0, k - 0.35) / k); g.lineTo(x1, y1); g.stroke();
          g.lineCap = "butt"; g.globalAlpha = 1;
        }
      }
      if (head) {
        // Model: a ring at its feet, portrait and HP bar above its head.
        g.globalAlpha = Math.max(0, fade);
        // The ring is the champion's hitbox, at its in-game size.
        const hb = view ? Math.max(6 * u, hitboxOf(en.champ) * kAt(p)) : rr * 1.2;
        footShadow(g, p.x, p.y, hb * 1.15, "240,96,90");
        g.strokeStyle = en.uid === s.focus ? "#f0605a" : "rgba(240,96,90,.55)"; g.lineWidth = 2.5 * u;
        g.beginPath(); g.ellipse(p.x, p.y, hb, hb * FLOOR_TILT, 0, 0, Math.PI * 2); g.stroke();
        g.globalAlpha = 1;
        const ev3 = en.died === null ? veilAt(en.uid, time) : null;
        if (ev3) veilRing(g, p.x, p.y, hb * 1.2, ev3, u, null);
        if (en.died === null) {
          const bw = rr * 2;
          drawIcon(og, iconRow(en.champ), 0, head.x - bw / 2 - 22 * u, head.y - 10 * u, 18 * u, true);
          hpBar(og, head.x - bw / 2, head.y - 4 * u, bw, d.hp / en.max, "#f0605a");
          if (held) ccBadge(og, head.x, head.y - 10 * u, held.x, held.a - time, held.a - held.t, u);
        }
        continue;
      }
      g.globalAlpha = Math.max(0, fade) * born;
      g.fillStyle = "rgba(240,96,90,.25)";
      g.beginPath(); g.arc(p.x, p.y, rr + 5 * u, 0, Math.PI * 2); g.fill();
      if (en.died !== null && extras()) g.filter = "grayscale(1)";
      const ev2 = en.died === null ? veilAt(en.uid, time) : null;
      if (ev2) g.globalAlpha *= VEIL_LOOK[ev2][2];
      drawIcon(g, iconRow(en.champ), 0, p.x - rr, p.y - rr, rr * 2, true);
      g.globalAlpha = Math.max(0, fade) * born;
      g.filter = "none";
      if (ev2) veilRing(g, p.x, p.y, rr + 8 * u, ev2, u, null);
      g.strokeStyle = en.uid === s.focus ? "#f0605a" : "rgba(240,96,90,.6)"; g.lineWidth = 3 * u;
      g.beginPath(); g.arc(p.x, p.y, rr, 0, Math.PI * 2); g.stroke();
      hpBar(og, p.x - rr, p.y - rr - 14 * u, rr * 2, d.hp / en.max, "#f0605a");
      if (held) ccBadge(og, p.x, p.y - rr - 20 * u, held.x, held.a - time, held.a - held.t, u);
      if (en.died !== null) {
        g.strokeStyle = "#f4f4f4"; g.lineWidth = 5 * u;
        g.beginPath(); g.moveTo(p.x - rr * 0.6, p.y - rr * 0.6); g.lineTo(p.x + rr * 0.6, p.y + rr * 0.6);
        g.moveTo(p.x + rr * 0.6, p.y - rr * 0.6); g.lineTo(p.x - rr * 0.6, p.y + rr * 0.6); g.stroke();
      }
      g.globalAlpha = 1;
    }

    // Summons: a ring at the model's feet, or their icon where there's no model (2D, or still loading).
    for (const q of summonsNow) {
      const head = heads["s" + q.s.u], rs = r * 0.6;
      g.globalAlpha = q.alpha;
      if (head) {
        footShadow(g, q.p.x, q.p.y, rs * 1.3, "143,211,255");
      } else {
        g.fillStyle = "rgba(143,211,255,.18)";
        g.beginPath(); g.arc(q.p.x, q.p.y, rs + 4 * u, 0, Math.PI * 2); g.fill();
        const im = summonIcon(q.s.x);
        if (im) {
          g.save(); g.beginPath(); g.arc(q.p.x, q.p.y, rs, 0, Math.PI * 2); g.clip();
          g.drawImage(im, q.p.x - rs, q.p.y - rs, rs * 2, rs * 2); g.restore();
        }
        g.strokeStyle = "#8fd3ff"; g.lineWidth = 2 * u;
        g.beginPath(); g.arc(q.p.x, q.p.y, rs, 0, Math.PI * 2); g.stroke();
      }
      g.globalAlpha = 1;
    }

    // You.
    const frac = s.selfHp / fight.maxHp;
    const myHead = heads.me;
    let labelY = meY + R + 30 * u;
    if (myHead) {
      const hb = view ? Math.max(6 * u, hitboxOf(trace.champion) * kAt({ x: meX, y: meY })) : R * 1.2;
      footShadow(g, meX, meY, hb * 1.15, "143,211,255");
      g.strokeStyle = s.dead ? "rgba(120,120,120,.6)" : "#8fd3ff"; g.lineWidth = 2.5 * u;
      g.beginPath(); g.ellipse(meX, meY, hb, hb * FLOOR_TILT, 0, 0, Math.PI * 2); g.stroke();
      hpBar(og, myHead.x - R, myHead.y - 4 * u, R * 2, frac, frac < 0.3 ? "#f0605a" : "#5fd38a", (s.shield || 0) / fight.maxHp);
      labelY = meY + R * 0.5 + 26 * u;
    } else {
      g.fillStyle = s.dead ? "rgba(120,120,120,.2)" : "rgba(143,211,255,.18)";
      g.beginPath(); g.arc(meX, meY, R + 7 * u, 0, Math.PI * 2); g.fill();
      if (s.dead || s.cc) g.filter = s.dead ? "grayscale(1) brightness(.5)" : "saturate(.4)";
      const mv = s.dead ? null : veilAt(-1, time);
      g.globalAlpha = mv ? VEIL_LOOK[mv][2] : 1;
      drawIcon(g, champ.row, 0, meX - R, meY - R, R * 2, true);
      g.globalAlpha = 1;
      g.filter = "none";
      g.strokeStyle = "#8fd3ff"; g.lineWidth = 3 * u;
      g.beginPath(); g.arc(meX, meY, R, 0, Math.PI * 2); g.stroke();
      hpBar(og, meX - R, meY - R - 16 * u, R * 2, frac, frac < 0.3 ? "#f0605a" : "#5fd38a", (s.shield || 0) / fight.maxHp);
    }
    if (s.cc && !s.dead) {
      const cy = myHead ? myHead.y - 18 * u : meY - R - 30 * u;
      og.strokeStyle = "#b388ff"; og.lineWidth = 3 * u;
      for (let i = 0; i < 3; i++) {
        const a = time * 5 + i * 2.1;
        og.beginPath(); og.arc(meX + Math.cos(a) * R * 0.8, cy + Math.sin(a) * 6 * u, 5 * u, 0, Math.PI * 2); og.stroke();
      }
      const c = s.ccOn, kind = (c && c.x) || "stun";
      const top = myHead ? myHead.y - 10 * u : meY - R - 22 * u;
      if (c) ccBadge(og, meX, top, kind, c.a - time, c.a - c.t, u);
      else floatText(og, CC_LOOK.stun[0], meX, labelY, 1, CC_LOOK.stun[1], 15 * u);
    }
    const myState = s.dead ? null : veilAt(-1, time);
    if (myState) veilRing(og, meX, meY, (myHead ? R * 0.9 : R) + 6 * u, myState, u, s.cc ? null : labelY);
    if (s.dead) floatText(og, T("SLAIN"), meX, labelY, 1, "#f0605a", 18 * u);
    else if (time < fight.engage) floatText(og, T("ENEMIES ENGAGE IN {n} s", { n: (fight.engage - time).toFixed(1) }), meX, labelY + (s.cc ? 18 * u : 0), 0.8, "#8295a8", 13 * u);

    // On-hit passives.
    const procFx = FX && FX.has(champ.id, "P") ? FX.roles(champ.id, "P") : null;
    if (!(procFx && (procFx.hit || procFx.buff))) for (const pr of fight.procs) {
      const age = time - pr.t;
      if (age < 0 || age > 0.4) continue;
      const p = posOf(pr.u);
      g.strokeStyle = SLOT_COLORS[pr.s]; g.globalAlpha = 1 - age / 0.4; g.lineWidth = 4 * u;
      g.beginPath(); g.arc(p.x, p.y, r + 10 * u + age * 40 * u, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1;
    }

    // Damage numbers.
    for (const n of fight.numbers) {
      const age = time - n.t;
      if (age < 0 || age > 0.9 || n.a < 1) continue;
      const p = posOf(n.u);
      const head = heads["e" + n.u];
      const baseY = (numTop.get(n.u) ?? (head ? head.y - 20 * u : p.y - r - 26 * u)) - (n.fan || 0) * 16 * u;
      const fl = floating(n.crit ? FLOAT.crit : FLOAT.hit, age, n.side || 1, n.t * 997 + n.u, u);
      if (!fl) continue;
      gameNumber(overlay, Math.round(n.a).toString(), (head ? head.x : p.x) + fl.dx, baseY - fl.dy, fl.alpha,
        FLOAT_COLORS[n.x] || FLOAT_COLORS.true, fl.size, n.crit ? CRIT_ICONS[n.x] : null);
    }

    $("kills").textContent = String(s.kills);
    $("dmg").textContent = Math.round(s.damage).toLocaleString();
    // The chosen mode's running total for this fight, next to the damage (older replays don't carry it).
    const showMode = mode !== "damage" && trace.fight[MODES[mode].fight] !== undefined;
    $("modeHud").hidden = !showMode;
    if (showMode) { $("modeName").textContent = MODES[mode].label; $("modeVal").textContent = modeValue(mode, MODES[mode].now(s)); }
    // Crits: a flash where the attack lands.
    if (extras() && !(atkFx && atkFx.crit))
      for (const a of fight.attacks) {
        const age = time - a.t;
        if (!a.f || age < 0 || age > 0.25) continue;
        const p = posOf(a.u), head = heads["e" + a.u], cx = p.x, cy = head ? (p.y + head.y) / 2 : p.y;
        og.globalAlpha = 1 - age / 0.25; og.strokeStyle = "#ffd36b"; og.lineWidth = 3 * u;
        og.beginPath();
        for (let i = 0; i < 8; i++) {
          const ang = i * Math.PI / 4 + 0.3, r0 = (10 + age * 60) * u, r1 = r0 + (i % 2 ? 14 : 24) * u;
          og.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0); og.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
        }
        og.stroke(); og.globalAlpha = 1;
      }

    // Healing on you: green numbers.
    for (const h of fight.heals) {
      const age = time - h.t;
      if (age < 0 || age > 1 || h.a < 5) continue;
      const top = myHead ? myHead.y - 30 * u : meY - R - 40 * u;
      const fl = floating(FLOAT.heal, age, 1, h.t * 997, u);
      if (fl) gameNumber(og, "+" + Math.round(h.a), meX + 40 * u + fl.dx, top + 40 * 0.7 * u - fl.dy, fl.alpha, FLOAT_COLORS.heal, fl.size * 0.8);
    }

    // Shields on you: a white number and, outside Low graphics, a ring that fades as it ends.
    for (const sh of fight.shields) {
      const age = time - sh.t;
      if (age < 0 || age > (sh.l || 1)) continue;
      const top = myHead ? myHead.y - 30 * u : meY - R - 40 * u;
      if (age < 1) floatText(og, T("+{n} shield", { n: Math.round(sh.a) }), meX - 40 * u, top - age * 50 * u, 1 - age, "#eef3f8", 14 * u);
    }
    if ((s.shield || 0) > 1 && !s.dead && extras()) {
      og.globalAlpha = 0.35 + 0.15 * Math.sin(time * 6);
      og.strokeStyle = "#dbe8ff"; og.lineWidth = 3 * u;
      og.beginPath(); og.ellipse(meX, myHead ? meY : meY, R * 1.35, myHead ? R * 0.6 : R * 1.35, 0, 0, Math.PI * 2); og.stroke();
      og.globalAlpha = 1;
    }

    // Kills: a burst where the enemy falls; executes say so.
    for (const k of fight.kills) {
      const age = time - k.t;
      if (age < 0 || age > 0.9) continue;
      const p = posOf(k.u), head = heads["e" + k.u], y = head ? head.y : p.y - r;
      if (extras() && age < 0.5) {
        og.globalAlpha = 1 - age / 0.5; og.strokeStyle = k.f ? "#ff5a4f" : "#ffd36b"; og.lineWidth = 4 * u;
        og.beginPath(); og.ellipse(p.x, p.y, (30 + age * 160) * u, (12 + age * 60) * u, 0, 0, Math.PI * 2); og.stroke();
        og.globalAlpha = 1;
      }
      floatText(og, k.f ? T("EXECUTED") : T("KILL"), p.x, y - 30 * u - age * 30 * u, 1 - age / 0.9, k.f ? "#ff5a4f" : "#ffd36b", (k.f ? 18 : 16) * u);
    }

    // Dashes: a streak from where you set off.
    if (world && extras())
      for (const c of fight.casts) {
        if (c.t > time) break;
        const age = time - c.land;
        if (age < -0.05 || age > 0.35 || moveOf(champ.id, c.s) !== "dash" || !c.from) continue;
        const a = scr(worldAt(fight, c.t).me), b = scr(c.from);
        // A dash with no known start (or a hidden, zero-size canvas) has no finite ends, which would throw and stop the replay.
        if (![a.x, a.y, b.x, b.y].every(Number.isFinite)) continue;
        const grad = og.createLinearGradient(a.x, a.y, b.x, b.y);
        grad.addColorStop(0, "rgba(233,243,255,0)"); grad.addColorStop(1, "rgba(233,243,255,.7)");
        og.globalAlpha = Math.max(0, 1 - age / 0.35); og.strokeStyle = grad; og.lineWidth = 10 * u; og.lineCap = "round";
        og.beginPath(); og.moveTo(a.x, a.y); og.lineTo(b.x, b.y); og.stroke();
        og.lineCap = "butt"; og.globalAlpha = 1;
      }

    const held = s.cc ? (CC_LOOK[(s.ccOn && s.ccOn.x) || "stun"] || CC_LOOK.stun)[0] : "";
    $("state").textContent = s.dead ? T("Slain") : held ? (window.I18N.lang === "en" ? held[0] + held.slice(1).toLowerCase() : held) : "";
    return s;
  }

  // One of your casts as the game draws it (3D edition): its effect's parts for effects3d.js, in
  // device px. cast: at you as it starts; missile: out along its path at its speed (a line to its
  // range, else to the target or the spot aimed at); hit: on the target when it lands; area: on the
  // spot aimed at; buff: on the target for as long as your crowd control holds it.
  /** @typedef {typeof import("./effects3d.js").default} Effects */
  // who: the caster in a true 5v5 (its champion, abilities, the fight's crowd control and its uid); left out, you.
  /** @typedef {{id: string, geo: Record<string, SimTraceAbility>, ecc: SimEvEcc[], self: number}} SimCaster */
  /** @param {SimVfxPart[]} out @param {Effects} FX @param {SimEvCast} c @param {number} time @param {(p: SimXY) => SimXY} scr @param {(uid: number) => SimXY} posOf @param {SimCaster} [who] */
  function castEffects(out, FX, c, time, scr, posOf, who) {
    const since = time - c.t;
    const by = who || { id: champ.id, geo: fight.geo, ecc: fight.ecc, self: -1 };
    if (since < 0 || since > 10) return;
    const roles = FX.roles(by.id, c.s);
    if (!roles) return;
    const geo = by.geo[c.s] || {}, id = by.id, s = c.s;
    const from = scr(/** @type {SimXY} */ (c.from)), target = c.u !== undefined && c.u >= 0 ? posOf(c.u) : null;
    const aim = c.ax !== undefined ? scr({ x: c.ax, y: c.ay }) : target || from;
    const dir = { x: aim.x - from.x, y: aim.y - from.y }, dl = floorDist(from, aim) || 1;
    const fl = c.fl || 0;
    // Where a beam from you ends: a line's full range, or the target of one aimed at a champion
    // (none for circles and self casts, whose beams join points the replay doesn't place).
    const reach = c.x === "line" && geo.range > 0 ? geo.range : 0;
    const end = reach ? along(from, aim, reach) : c.x === "line" || c.x === "single" ? target || aim : null;
    // An effect with its charge-up built in (Lux's R: roles.early seconds) fires as the cast ends.
    const lead = roles.early ? time - c.land + roles.early : null;
    if (roles.cast) out.push({ champ: id, slot: s, role: "cast", t: lead ?? since, at: from, end, dir, dur: (c.a || 0) + (c.l || 0) + 0.5, h: 0, on: by.self });
    // When the missile reaches the target: a line at its speed, otherwise the flight the trace gives.
    let hitAt = c.land + fl;
    if (roles.missile) {
      let to = target || aim, dur = fl || 0.25;
      if (c.x === "terrain") {  // sent at a wall (Viego's E): it flies there and lands
        dur = geo.speed > 0 ? dl / geo.speed : dur;
        hitAt = c.land + dur;
      } else if (c.x === "line" && geo.speed > 0) {
        const range = geo.range || dl;
        to = along(from, aim, range);
        dur = range / geo.speed;
        if (target) hitAt = c.land + floorDist(from, target) / geo.speed;
        // One that stops on the first champion it hits (hooks, Ezreal's Q) ends there.
        if (target && c.f && roles.stop) { to = target; dur = hitAt - c.land; }
      }
      out.push({ champ: id, slot: s, role: "missile", t: lead ?? time - c.land, from, to, dur, kill: dur + (roles.early || 0), dir, h: 100, early: lead !== null });
    }
    if (roles.area) out.push({ champ: id, slot: s, role: "area", t: time - (c.x === "terrain" ? hitAt : c.land + fl), at: aim, src: from, dir, dur: c.l || 1, kill: c.l || undefined, h: 0 });
    // One sent at a wall hits the wall, never a champion.
    if (c.x === "terrain" && roles.hit) out.push({ champ: id, slot: s, role: "hit", t: time - hitAt, at: aim, src: from, dir, dur: 0.5, h: 0 });
    if (c.f && target) {
      if (roles.hit) out.push({ champ: id, slot: s, role: "hit", t: time - hitAt, at: target, src: from, dir, dur: 0.6, h: 0, on: c.u });
      if (roles.buff) {
        const held = by.ecc.find((e) => e.u === c.u && Math.abs(e.t - hitAt) < 0.4);
        const hold = held ? held.a - held.t : 1.5;
        out.push({ champ: id, slot: s, role: "buff", t: time - hitAt, at: target, dir, dur: hold, kill: hold, h: 0, on: c.u });
      }
    }
  }

  // The rest of the fight as the game draws it (3D edition), where the champions have effects: your
  // attacks (missile, hit, crit), your on-hit passive, and each enemy's abilities (cast, a missile to
  // you, the hit, and the crowd control it holds you in).
  /** @param {SimVfxPart[]} out @param {Effects} FX @param {number} time @param {SimFrameState} s @param {(uid: number) => SimXY} posOf @param {SimXY} me @param {SimEnemyState[]} alive */
  function moreEffects(out, FX, time, s, posOf, me, alive) {
    const id = champ.id, atk = FX.has(id, "attack") && FX.roles(id, "attack");
    if (atk && !s.dead) for (const a of fight.attacks) {
      if (a.t - a.fly > time) break;
      if (time - a.t > 1.5) continue;
      const to = posOf(a.u), dir = { x: to.x - me.x, y: to.y - me.y };
      if (atk.missile && a.fly > 0) out.push({ champ: id, slot: "attack", role: "missile", t: time - (a.t - a.fly), from: me, to, dur: a.fly, kill: a.fly, dir, h: 100 });
      const hit = a.f && atk.crit ? "crit" : "hit";
      if (atk[hit]) out.push({ champ: id, slot: "attack", role: hit, t: time - a.t, at: to, src: me, dir, dur: 0.4, h: 0, on: a.u });
    }
    // Crowd control's own look, the game's (a stun's swirl over the head), on whoever it holds: your crowd
    // control on enemies and the enemies' on you, from when it lands until it ends.
    if (FX.has("cc", "stun")) {
      /** @param {SimEvCc | SimEvEcc} c @param {SimXY} at @param {number} on */
      const held = (c, at, on) => { if (c.x === "stun" && at) out.push({ champ: "cc", slot: "stun", role: "buff", t: time - c.t, at, dur: c.a - c.t, kill: c.a - c.t, h: 190, on }); };
      for (const c of fight.ecc) { if (c.t > time) break; if (time < c.a) held(c, posOf(c.u), c.u); }
      if (!s.dead) for (const c of fight.cc) { if (c.t > time) break; if (time < c.a) held(c, me, -1); }
    }
    const pas = FX.has(id, "P") && FX.roles(id, "P");
    if (pas) for (const pr of fight.procs) {
      if (pr.t > time) break;
      if (time - pr.t > 1.5) continue;
      const role = pas.hit ? "hit" : "buff";
      out.push({ champ: id, slot: "P", role, t: time - pr.t, at: posOf(pr.u), dur: 0.6, h: 0, on: pr.u });
    }
    for (const en of alive) {
      if (!FX.has(en.champ, "Q") && !FX.has(en.champ, "R")) continue;
      const from = posOf(en.uid), dir = { x: me.x - from.x, y: me.y - from.y };
      const dist = floorDist(from, me);
      for (const c of fight.enemyCasts.get(en.uid) || []) {
        if (c.t > time) break;
        if (time - c.t > 4 || (en.died !== null && c.t > en.died)) continue;
        const roles = FX.has(en.champ, c.s) && FX.roles(en.champ, c.s);
        if (!roles) continue;
        const launch = c.t + 0.25, fly = Math.min(0.8, dist / 1400);
        if (roles.cast) out.push({ champ: en.champ, slot: c.s, role: "cast", t: time - c.t, at: from, end: me, dir, dur: 0.6, h: 0, on: en.uid });
        if (roles.missile) out.push({ champ: en.champ, slot: c.s, role: "missile", t: time - launch, from, to: me, dur: fly, kill: fly, dir, h: 100 });
        if (roles.area && !roles.missile) out.push({ champ: en.champ, slot: c.s, role: "area", t: time - launch, at: me, dir, dur: 1, h: 0 });
        if (roles.hit) out.push({ champ: en.champ, slot: c.s, role: "hit", t: time - launch - fly, at: me, src: from, dir, dur: 0.6, h: 0, on: -1 });
        if (roles.buff && c.cc) {
          const held = fight.cc.find((x) => Math.abs(x.t - c.t - 0.3) < 0.5);
          const hold = held ? held.a - held.t : 1.2;
          out.push({ champ: en.champ, slot: c.s, role: "buff", t: time - launch - fly, at: me, dir, dur: hold, kill: hold, h: 0, on: -1 });
        }
      }
    }
  }

  // A part on a champion (its cast, a buff or crowd control on it, a hit on it) ends when that champion falls,
  // as the game removes them with it; missiles and zones already out keep going.
  /** @param {SimVfxPart[]} fx @param {number} time @param {SimFrameState} s */
  function endWithDeaths(fx, time, s) {
    for (const q of fx) {
      if (q.on === undefined) continue;
      const en = q.on >= 0 ? s.enemies.get(q.on) : null;
      const died = q.on < 0 ? (fight.death && fight.death.t <= time ? fight.death.t : null) : en ? en.died : null;
      if (died === null) continue;
      const end = died - (time - q.t);
      if (end < (q.kill !== undefined ? q.kill : q.dur)) q.kill = Math.max(0, end);
    }
  }

  // One of your abilities drawn to scale where it was aimed: a line's path and missile,
  // a circle landing after its missile flies, a cone, or a ring around you.
  // geoBy and id: the caster's abilities and champion in a true 5v5 (left out, yours).
  /** @param {CanvasRenderingContext2D} g @param {SimEvCast} c @param {number} time @param {string} col @param {(p: SimXY) => SimXY} scr @param {number} u @param {Record<string, SimTraceAbility>} [geoBy] @param {string} [id] */
  function drawShape(g, c, time, col, scr, u, geoBy, id) {
    const geo = (geoBy || fight.geo)[c.s] || {};
    const cf = /** @type {SimXY} */ (c.from);  // drawn only on positional traces, where every cast has one
    const from = scr(cf), aim = scr({ x: c.ax, y: c.ay });
    const fl = c.fl || 0, since = time - c.land, hitAge = since - fl;
    const dx = aim.x - from.x, dy = aim.y - from.y;
    // Sizes on the floor at the caster (px per game unit there; the view's perspective shrinks far ones).
    const k = kAt(from);
    // The screen point a share f of the way from the caster to the spot aimed at (past it for f > 1), along the floor.
    const at = (/** @type {number} */ f) => scr({ x: cf.x + (c.ax - cf.x) * f, y: cf.y + (c.ay - cf.y) * f });
    if (since < 0) return;
    g.save();
    g.strokeStyle = col; g.fillStyle = col;
    if (c.x === "line") {
      // With its missile speed (newer traces), the head flies at that speed out to the ability's
      // range; older traces only know the flight to the target.
      const wl = Math.hypot(c.ax - cf.x, c.ay - cf.y) || 1;
      let reach = geo.speed > 0 ? (geo.range || wl) / wl : 1;
      let span = geo.speed > 0 ? (geo.range || wl) / geo.speed : fl > 0 ? fl * 1.25 : 0.15;
      // One that stops on the first champion it hits ends at the target (its flight there is fl).
      const stop = stopsOnHit[String(id || champ.id).toLowerCase()];
      if (c.f && fl > 0 && geo.speed > 0 && stop && stop.includes(c.s)) { reach = Math.min(reach, (fl * geo.speed) / wl); span = fl; }
      const p = reach * Math.min(1, since / span), fade = since > span ? 1 - (since - span) / 0.3 : 1;
      if (fade > 0) {
        const w = Math.max(3 * u, (geo.width || 80) * k);
        g.globalAlpha = 0.16 * fade; g.lineWidth = w;
        const end = at(reach), head = at(p);
        g.beginPath(); g.moveTo(from.x, from.y); g.lineTo(end.x, end.y); g.stroke();
        const ex = end.x - from.x, ey = end.y - from.y, el = Math.hypot(ex, ey) || 1, tail = 50 * u * Math.min(1, p * 4);
        g.globalAlpha = fade; g.lineWidth = Math.max(5 * u, w * 0.7); g.lineCap = "round";
        g.beginPath(); g.moveTo(head.x - (ex / el) * tail, head.y - (ey / el) * tail); g.lineTo(head.x, head.y); g.stroke();
      }
    } else if (c.x === "circle") {
      const rad = Math.max(8 * u, (geo.radius || 250) * kAt(aim));
      if (hitAge < 0) {
        // In flight: the landing spot outlined, the missile on its way.
        const p = since / Math.max(0.05, fl);
        g.globalAlpha = 0.5; g.lineWidth = 2 * u; g.setLineDash([6 * u, 6 * u]);
        g.beginPath(); g.ellipse(aim.x, aim.y, rad, rad * FLOOR_TILT, 0, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
        g.globalAlpha = 1; g.beginPath(); const m = at(Math.min(1, p)); g.arc(m.x, m.y, 9 * u, 0, Math.PI * 2); g.fill();
      } else if (hitAge < 0.5) {
        const p = ease(hitAge / 0.5);
        g.globalAlpha = 0.28 * (1 - p); g.beginPath(); g.ellipse(aim.x, aim.y, rad, rad * FLOOR_TILT, 0, 0, Math.PI * 2); g.fill();
        const r2 = rad * (0.9 + 0.15 * p);
        g.globalAlpha = 1 - p; g.lineWidth = 4 * u; g.beginPath(); g.ellipse(aim.x, aim.y, r2, r2 * FLOOR_TILT, 0, 0, Math.PI * 2); g.stroke();
      }
    } else if (c.x === "cone") {
      if (since < 0.45) {
        // Drawn flat on the floor: squeezed top to bottom as the camera sees it.
        const p = ease(since / 0.45), a0 = Math.atan2(dy / FLOOR_TILT, dx), half = ((geo.angle || 45) * Math.PI) / 360;
        const rad = Math.max(20 * u, (geo.range || 600) * k);
        g.globalAlpha = 0.3 * (1 - p);
        g.translate(from.x, from.y); g.scale(1, FLOOR_TILT);
        g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, rad * (0.6 + 0.4 * p), a0 - half, a0 + half); g.closePath(); g.fill();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalAlpha = 1 - p; g.lineWidth = 3 * u; g.stroke();
      }
    } else if (c.x === "terrain") {
      // Sent at a wall (Viego's E): the spectre flies there, then the Mist hangs over that stretch of wall.
      const fly = geo.speed > 0 ? Math.hypot(c.ax - cf.x, c.ay - cf.y) / geo.speed : 0.3, rad = Math.max(20 * u, 450 * k);
      if (since < fly) {
        const p = since / fly;
        g.globalAlpha = 1; g.beginPath(); g.arc(from.x + dx * p, from.y + dy * p, 9 * u, 0, Math.PI * 2); g.fill();
      } else if (since - fly < 1) {
        const p = ease((since - fly) / 1);
        g.globalAlpha = 0.22 * (1 - p); g.beginPath(); g.ellipse(aim.x, aim.y, rad, rad * FLOOR_TILT, 0, 0, Math.PI * 2); g.fill();
      }
    } else if (c.x === "self") {
      if (since < 0.5) {
        const p = ease(since / 0.5), rad = Math.max(20 * u, (geo.radius || 300) * k);
        g.globalAlpha = 0.25 * (1 - p); g.beginPath(); g.ellipse(from.x, from.y, rad, rad * FLOOR_TILT, 0, 0, Math.PI * 2); g.fill();
        const r2 = rad * (0.7 + 0.3 * p);
        g.globalAlpha = 1 - p; g.lineWidth = 4 * u; g.beginPath(); g.ellipse(from.x, from.y, r2, r2 * FLOOR_TILT, 0, 0, Math.PI * 2); g.stroke();
      }
    }
    g.restore();
  }

  // A damage or heal number in the game's style: heavy type with a thick dark outline.
  // Where a floating number is `age` s after it appears: offset from its start (px, up is positive), size and alpha;
  // null once it has faded. side: 1 flies right, -1 left. u: the arena's px per layout unit.
  /** @param {typeof FLOAT.hit} spec @param {number} age @param {number} side @param {number} seed @param {number} u */
  function floating(spec, age, side, seed, u) {
    if (age < 0 || age > spec.hold + spec.fade) return null;
    const rnd = (/** @type {number} */ i) => { const v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453; return v - Math.floor(v); };
    const k = 0.7 * u;  // 1080p px -> arena px
    const vx = (spec.vx[0] + (spec.vx[1] - spec.vx[0]) * rnd(1)) * side, vy = spec.vy[0] + (spec.vy[1] - spec.vy[0]) * rnd(2);
    const ox = spec.at[0] * side + spec.jitter * (rnd(3) * 2 - 1), oy = spec.at[1] + spec.jitter * (rnd(4) * 2 - 1);
    const dx = ox + vx * age + 0.5 * spec.pull[0] * side * age * age, dy = oy + vy * age - 0.5 * spec.pull[1] * age * age;
    const scale = spec.scale * (1 + spec.pop * Math.max(0, 1 - age / spec.shrink));
    const alpha = age < spec.hold ? 1 : 1 - (age - spec.hold) / spec.fade;
    return { dx: dx * k, dy: dy * k, size: FLOAT_SIZE * scale * k, alpha };
  }
  // A game-style number: bold, outlined, with a drop shadow; a crit icon before it when given.
  /** @param {CanvasRenderingContext2D} g @param {string} text @param {number} x @param {number} y @param {number} alpha @param {[string, string]} colors @param {number} size @param {HTMLImageElement | null} [icon] */
  function gameNumber(g, text, x, y, alpha, [fill, outline], size, icon = null) {
    g.globalAlpha = Math.max(0, Math.min(1, alpha));
    g.font = `800 ${size}px "Geist", system-ui, sans-serif`;
    g.textAlign = "center"; g.lineJoin = "round";
    const sh = Math.max(1, size / 14);
    g.fillStyle = "rgba(0,0,0,.75)"; g.fillText(text, x + sh, y + sh);
    g.lineWidth = Math.max(2, size / 7); g.strokeStyle = outline; g.strokeText(text, x, y);
    g.fillStyle = fill; g.fillText(text, x, y);
    if (icon && icon.complete && icon.naturalWidth) {
      const w = g.measureText(text).width, s = size * 1.1;
      g.drawImage(icon, x - w / 2 - s * 0.9, y - s * 0.8, s, s);
    }
    g.lineJoin = "miter"; g.globalAlpha = 1;
  }
  /** @param {CanvasRenderingContext2D} g @param {string} text @param {number} x @param {number} y @param {number} alpha @param {string} color @param {number} size */
  function floatText(g, text, x, y, alpha, color, size) {
    g.globalAlpha = Math.max(0, Math.min(1, alpha));
    g.font = `600 ${size}px "Geist Mono", ui-monospace, monospace`;
    g.textAlign = "center";
    g.lineWidth = Math.max(2, size / 6); g.strokeStyle = "rgba(0,0,0,.8)"; g.strokeText(text, x, y);
    g.fillStyle = color; g.fillText(text, x, y);
    g.globalAlpha = 1;
  }

  // ---------- timeline ----------
  const track = $("track"), tc = $("trackCanvas"), tg = /** @type {CanvasRenderingContext2D} */ (tc.getContext("2d"));
  // The track is drawn once into a spare canvas (again when the fight, size or quality changes);
  // each frame only copies it and adds the playhead.
  /** @type {HTMLCanvasElement & {fight?: SimFight | SimTeamFight}} */
  const trackCache = document.createElement("canvas");
  const tcg = /** @type {CanvasRenderingContext2D} */ (trackCache.getContext("2d"));
  let trackKey = "";
  function drawTrack() {
    const cur = team || fight;
    if (!cur) return;
    const dpr = pixelRatio();
    const w = Math.round(track.clientWidth * dpr), h = Math.round(track.clientHeight * dpr);
    if (!w || !h) return; // hidden (another Simulator tab is open): nothing to draw until it shows
    if (tc.width !== w || tc.height !== h) { tc.width = w; tc.height = h; }
    const key = w + "x" + h;
    if (trackKey === key && trackCache.fight === cur) return;
    trackKey = key; trackCache.fight = cur;
    trackCache.width = w; trackCache.height = h;
    const tg = tcg;
    if (team) { teamTrack(tg, team, w, h, dpr); return; }
    const W = w, H = h, X = (/** @type {number} */ s) => (s / fight.duration) * W;
    tg.clearRect(0, 0, W, H);
    tg.fillStyle = "#14171b"; tg.fillRect(0, 0, W, H);
    for (const c of fight.cc) { tg.fillStyle = "rgba(179,136,255,.35)"; tg.fillRect(X(c.t), 0, Math.max(2, X(c.a) - X(c.t)), H); }
    // Your HP line.
    tg.strokeStyle = "#f0605a"; tg.lineWidth = 1.5 * dpr; tg.beginPath();
    tg.moveTo(0, H * 0.1);
    for (const e of fight.self) tg.lineTo(X(e.t), H * (0.1 + 0.8 * (1 - e.hp / fight.maxHp)));
    tg.stroke();
    for (const c of fight.casts) {
      tg.fillStyle = SLOT_COLORS[c.s];
      const row = "QWER".indexOf(c.s);
      tg.fillRect(X(c.t), H * (0.2 + row * 0.16), Math.max(2 * dpr, X(c.a || 0.1)), H * 0.12);
    }
    tg.fillStyle = "#f4f4f4";
    for (const k of fight.kills) { tg.beginPath(); tg.arc(X(k.t), H * 0.1, 3 * dpr, 0, Math.PI * 2); tg.fill(); }
    if (fight.death) { tg.fillStyle = "#f0605a"; tg.fillRect(X(fight.death.t) - dpr, 0, 2 * dpr, H); }
    tg.fillStyle = "rgba(237,237,237,.45)"; tg.fillRect(X(fight.engage), 0, dpr, H);
  }
  function drawPlayhead() {
    drawTrack();
    if (!trackCache.width || !trackCache.height || !tc.width || !tc.height) return;
    const W = tc.width, H = tc.height, x = (t / (team || fight).duration) * W;
    tg.drawImage(trackCache, 0, 0);
    tg.fillStyle = "rgba(10,16,23,.45)"; tg.fillRect(x, 0, W - x, H);
    tg.fillStyle = "#ededed"; tg.fillRect(x - 1, 0, 3, H);
  }
  /** @param {PointerEvent} ev */
  function seek(ev) {
    const r = track.getBoundingClientRect();
    const length = (team || fight).duration;
    t = Math.max(0, Math.min(length, ((ev.clientX - r.left) / r.width) * length));
    shown.clear();
  }
  let dragging = false;
  track.addEventListener("pointerdown", (e) => { dragging = true; track.setPointerCapture(e.pointerId); seek(e); });
  track.addEventListener("pointermove", (e) => { if (dragging) seek(e); });
  track.addEventListener("pointerup", () => { dragging = false; });

  // ---------- 3D models ----------
  // Enemy models already asked for in this fight (prefetchModels), and how many seconds of the fight ahead to fetch.
  /** @type {Set<string>} */
  const modelsAhead = new Set();
  const MODELS_AHEAD = 6;
  // Starts loading every champion's model (and drops the last fight's).
  function teamModels() {
    const M = window.Models3D;
    if (!FULL || !M || !M.ok || !team) return;
    M.setFight(team.units[0].champ, team.units.slice(1).map((x) => x.champ)).catch(() => {});
  }
  // The 3D map (4.5 MB) is left out on auto for touch screens (phone data and battery).
  const mapOff = qualitySetting === "auto" && !!window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
  let modelMode = false;
  function attachModels() {
    if (!FULL) return;
    const M = window.Models3D;
    // The 3D map waits until a step above the lowest draws it (mapOff: never on auto on touch screens).
    if (!M || M.arena || !M.attach($("arena3d"), !antialias(), $("arenaMap"), lowQuality() || mapOff)) return;
    M.setDetail(antialias(), quality().fx);
    if (team) teamModels();
    else if (champ) setupModels();
  }
  window.addEventListener("models3d-ready", attachModels);
  attachModels();
  function setupModels() {
    if (!FULL) return;
    const M = window.Models3D;
    if (!M || !M.ok || !champ) return;
    const id = champ.id;
    // Only your champion here: a replay's enemies (up to 32, one after another) load just before they come in
    // (prefetchModels). Loading them all at once downloaded 10 to 40 MB of models on every visit.
    modelsAhead.clear();
    M.setFight(id, []).then((ok) => {
      if (!champ || champ.id !== id) return;
      modelMode = ok;
      video.pause();
      $("clipVideo").hidden = ok;
      $("clipNote").textContent = ok
        ? T("Click an ability (or press Q, W, E, R) and your champion casts it in the arena.")
        : T("No model for this champion yet, so casts play the ability's preview instead.");
    });
  }
  // The models of the enemies who come in within the next few seconds of the fight (more at a faster speed),
  // so each one is there when it arrives without fetching the ones who come in later, or never once the
  // visitor moves on. Each champion is asked for once per fight (models3d.js keeps what it loaded).
  /** @param {number} time */
  function prefetchModels(time) {
    const M = window.Models3D;
    if (!FULL || !M || !M.ok || !fight) return;
    const until = time + MODELS_AHEAD * Math.max(1, speed);
    for (const sp of fight.spawns.values()) {
      const key = String(sp.x).toLowerCase();
      if (sp.t <= until && !modelsAhead.has(key)) { modelsAhead.add(key); M.prefetch(sp.x); }
    }
  }
  // Ability button or key: the model's animation, or the clip without a model.
  /** @param {string} slot */
  function showAbility(slot) {
    showCaption(slot);
    if (modelMode && window.Models3D) window.Models3D.previewRole(slot);
    playSound(champ, slot, 1);
  }

  // ---------- ability and death sounds ----------
  // With the 3D models, each cast plays its ability's sound and each death the champion's death sound.
  // replay-data/sounds/ holds them all joined into one file (tools/build_game_sounds.py); without it, the
  // website's pack in /assets/sounds/ (tools/pack_clip_sounds.py, ability sounds only, so deaths are silent).
  // Browsers only allow sound after the first click or key.
  // On or off follows the site setting sound (on unless it is false); the Sound button changes it too.
  const readSound = () => siteSettings().sound !== false;
  const saveSound = () => {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...siteSettings(), sound: soundOn })); } catch (e) {}
    try { if (window.parent !== window) window.parent.dispatchEvent(new Event("deeparam-settings")); } catch (e) {}
  };
  let soundOn = readSound(), gestured = false;
  /** @type {{file?: string, clips?: Record<string, Record<string, [number, number]>>}} */
  let soundFiles = {};
  onSettings(() => { const on = readSound(); if (on !== soundOn) { soundOn = on; syncSound(); if (gestured) requestSounds(); } });
  // Master volume from the slider, 0 to 1, remembered between visits.
  let masterVolume = 0.8;
  try { const v = parseFloat(/** @type {string} */ (localStorage.getItem("replayVolume"))); if (v >= 0 && v <= 1) masterVolume = v; } catch (e) {}
  let soundBase = DATA + "sounds/";
  /** @param {string} base */
  const loadSounds = (base) => fetch(base + "sounds.json" + BUST).then((r) => (r.ok ? r.json() : null)).then((m) => {
    if (m && m.clips) { soundFiles = m; soundBase = base; return true; }
    return false;
  }).catch(() => false);
  // The site serves files whole (no byte ranges), so a player can't jump into the middle of one and every
  // clip would start at 0:00, which is Aatrox's first sound. A copy held in memory can be jumped into.
  /** @type {string | null} */
  let soundUrl = null;
  // On the website (/embed/...) replay-data/sounds/ is never there, so only local copies try it first.
  // The pack is several MB, so it is only fetched once sound can actually play: after the first click or key, with
  // sound on. Until it arrives, playSound() uses the synthesized tones.
  let soundsRequested = false;
  function requestSounds() {
    requestMapSounds();
    if (soundsRequested || !soundOn) return;
    soundsRequested = true;
    (location.pathname.startsWith("/embed/") ? Promise.resolve(false) : loadSounds(DATA + "sounds/")).then((ok) => ok || loadSounds("/assets/sounds/")).then((ok) => {
      if (!ok) return;
      fetch(soundBase + soundFiles.file + BUST).then((r) => (r.ok ? r.blob() : null)).then((b) => {
        if (b) soundUrl = URL.createObjectURL(b);
      }).catch(() => {});
    });
  }
  // A few audio players reused round robin. Each is started once inside the first click or
  // key press, which lets it play later from the animation loop (Safari needs this per player).
  /** @type {(HTMLAudioElement & {stopTimer?: ReturnType<typeof setTimeout>})[]} */
  const voices = [];
  let nextVoice = 0;
  function silentWav() {
    const n = 400, b = new Uint8Array(44 + n), v = new DataView(b.buffer);
    const str = (/** @type {number} */ o, /** @type {string} */ t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
    str(0, "RIFF"); v.setUint32(4, 36 + n, true); str(8, "WAVEfmt "); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true);
    v.setUint16(32, 1, true); v.setUint16(34, 8, true); str(36, "data"); v.setUint32(40, n, true); b.fill(128, 44);
    return "data:audio/wav;base64," + btoa(String.fromCharCode(...b));
  }
  function unlockVoices() {
    const silent = silentWav();
    for (let i = 0; i < 6; i++) {
      const a = new Audio(silent);
      const p = a.play();
      if (p && p.catch) p.catch(() => {});
      voices.push(a);
    }
  }
  // A short synthesized tone per ability (lower for the ultimate, falling for a death).
  /** @type {AudioContext | null} */
  let audio = null;
  const audioCtx = () => {
    try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no Web Audio */ }
    if (audio && audio.state === "suspended") audio.resume().catch(() => {});
    return audio;
  };
  /** @type {Record<string, [number, number]>} */
  const TONES = { Q: [660, 0.12], W: [520, 0.12], E: [440, 0.14], R: [220, 0.35], P: [780, 0.08], D: [300, 0.45] };
  /** @param {string} slot @param {number} volume */
  function synth(slot, volume) {
    const [freq, len] = TONES[slot] || TONES.Q;
    try {
      if (!audioCtx()) return;
      const ac = /** @type {AudioContext} */ (audio);
      const now = ac.currentTime, osc = ac.createOscillator(), gain = ac.createGain();
      osc.type = slot === "R" ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(slot === "D" ? freq / 3 : freq * 1.5, now + len);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.18 * volume * masterVolume), now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + len);
      osc.connect(gain).connect(ac.destination);
      osc.start(now); osc.stop(now + len + 0.02);
    } catch (e) { /* no Web Audio */ }
  }
  /** @param {SimIndexChampion | null | undefined} c @param {string} slot @param {number} volume */
  function playSound(c, slot, volume) {
    if (!soundOn || !gestured || !c || masterVolume === 0) return;
    // Until the game's sounds have loaded (or if they can't), a tone of our own.
    const packed = soundUrl && voices.length && soundFiles.clips && soundFiles.clips[c.id] && soundFiles.clips[c.id][slot];
    if (!packed) { if (!soundUrl) synth(slot, volume); return; }
    const a = voices[nextVoice++ % voices.length];
    a.pause();
    clearTimeout(a.stopTimer);
    a.volume = Math.min(1, volume * masterVolume);
    // Every champion's clips sit in one file; jump to this clip's start.
    const src = /** @type {string} */ (soundUrl);
    const start = () => {
      a.currentTime = packed[0];
      const p = a.play();
      if (p && p.catch) p.catch(() => {});
    };
    a.onplaying = () => { clearTimeout(a.stopTimer); a.stopTimer = setTimeout(() => a.pause(), packed[1] * 1000); };
    if (a.dataset.src === src && a.readyState >= 1) start();
    else {
      a.dataset.src = src;
      a.onloadedmetadata = () => { a.onloadedmetadata = null; start(); };
      a.src = src;
    }
  }
  // ---------- map sounds: ambience, announcer, Mayhem sounds ----------
  // /assets/sounds/map.json (tools/build_map_sounds.py): the Howling Abyss's ambience, a loop heard softly while
  // the fight plays; the announcer's lines for your kills, multikills and death, in the voice picked in the
  // site's settings ("announcer", or "off"); and a few Mayhem sounds (a champion kill, Poro Charge, Hellbent).
  // Web Audio plays them from decoded buffers, fetched once sound can play.
  const MAP_SOUNDS = "/assets/sounds/";
  const ANNOUNCERS = ["female1", "male1", "pyke", "rhaast", "maverick", "pundit"];
  const AMBIENCE_VOLUME = 0.3, MULTIKILL_GAP = 10, PENTA_GAP = 30, QUIET_FOR = 15;
  /** @returns {string} */
  const readAnnouncer = () => { const a = siteSettings().announcer; return a === "off" || ANNOUNCERS.includes(/** @type {string} */ (a)) ? /** @type {string} */ (a) : ANNOUNCERS[0]; };
  let announcer = readAnnouncer();
  onSettings(() => { announcer = readAnnouncer(); });
  /** @typedef {[number, number]} Seg a clip in the file: [start, length] in seconds */
  /** @type {{file: string, ambience?: {file: string}, clips?: Record<string, Seg>, announcers?: Record<string, Record<string, Seg>>} | null} */
  let mapSounds = null;
  /** @type {AudioBuffer | null} */
  let mapBuffer = null;
  /** @type {AudioBuffer | null} */
  let ambBuffer = null;
  let mapRequested = false;
  function requestMapSounds() {
    if (mapRequested || !soundOn || !audioCtx()) return;
    mapRequested = true;
    const ac = /** @type {AudioContext} */ (audio);
    /** @param {string} file @returns {Promise<AudioBuffer>} */
    const decode = (file) => fetch(MAP_SOUNDS + file + BUST).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
      .then((b) => new Promise((ok, fail) => ac.decodeAudioData(b, ok, fail)));
    fetch(MAP_SOUNDS + "map.json" + BUST).then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((/** @type {NonNullable<typeof mapSounds>} */ m) => {
      mapSounds = m;
      decode(m.file).then((b) => { mapBuffer = b; }).catch(() => {});
      if (m.ambience) decode(m.ambience.file).then((b) => { ambBuffer = b; }).catch(() => {});
    }).catch(() => {});
  }
  const canPlayMap = () => soundOn && gestured && masterVolume > 0 && audio;
  /** @param {Seg | undefined} seg @param {number} volume @param {number} [at] */
  function playMapSound(seg, volume, at) {
    if (!seg || !mapBuffer || !canPlayMap()) return;
    const ac = /** @type {AudioContext} */ (audio);
    const src = ac.createBufferSource(), gain = ac.createGain();
    src.buffer = mapBuffer;
    gain.gain.value = Math.min(1, volume * masterVolume);
    src.connect(gain).connect(ac.destination);
    src.start(at || ac.currentTime, seg[0], seg[1]);
  }
  // One announcer line at a time, like the game: a line waits for the one before it, and is dropped
  // when the queue is already long (fast playback).
  let announceFree = 0;
  /** @param {string} line */
  function announce(line) {
    const lines = mapSounds && mapSounds.announcers && mapSounds.announcers[announcer];
    if (!lines || !lines[line] || !canPlayMap()) return;
    const ac = /** @type {AudioContext} */ (audio);
    const at = Math.max(ac.currentTime + 0.25, announceFree);
    if (at - ac.currentTime > 3) return;
    playMapSound(lines[line], 0.9, at);
    announceFree = at + lines[line][1] + 0.1;
  }
  // The ambience runs in a loop from the first time it can, louder while the fight plays and silent otherwise.
  /** @type {GainNode | null} */
  let ambGain = null;
  let ambLevel = -1;
  function syncAmbience() {
    if (!ambBuffer || !audio) return;
    if (!ambGain) {
      ambGain = audio.createGain();
      ambGain.gain.value = 0;
      const src = audio.createBufferSource();
      src.buffer = ambBuffer;
      src.loop = true;
      src.connect(ambGain).connect(audio.destination);
      src.start();
    }
    const level = canPlayMap() && playing && !document.hidden ? AMBIENCE_VOLUME * masterVolume : 0;
    if (level !== ambLevel) { ambLevel = level; ambGain.gain.setTargetAtTime(level, audio.currentTime, 0.4); }
  }
  // The announcer's lines for a fight, worked out once: first blood, then each multikill the first time you
  // reach it (kills each within 10 s of the last; a penta may come up to 30 s after the quadra), "an enemy
  // has been slain" when nothing was said for a while (endless waves would otherwise talk over every kill),
  // the ace when every enemy is down, and your death.
  /** @param {SimFight} f */
  function announcerLines(f) {
    const kills = f.kills;
    /** @type {{t: number, line: string}[]} */
    const out = [];
    /** @type {Set<string>} */
    const said = new Set();
    let last = -Infinity;
    const chain = (/** @type {number} */ j) => { let n = 1; while (j - n >= 0 && kills[j - n + 1].t - kills[j - n].t <= MULTIKILL_GAP) n++; return n; };
    kills.forEach((k, i) => {
      let streak = Math.min(5, chain(i));
      if (streak < 5 && i > 0 && chain(i - 1) >= 4 && k.t - kills[i - 1].t <= PENTA_GAP) streak = 5;
      const tier = i === 0 ? "first" : ["kill", "kill", "double", "triple", "quadra", "penta"][streak];
      const line = tier !== "kill" && !said.has(tier) ? tier : k.t - last >= QUIET_FOR ? "kill" : null;
      if (line) { said.add(line); last = k.t; out.push({ t: k.t, line }); }
      if (i === kills.length - 1 && f.spawns.size > 1 && kills.length >= f.spawns.size) out.push({ t: k.t, line: "ace" });
    });
    if (f.death) out.push({ t: f.death.t, line: "slain" });
    return out;
  }
  // The map's sounds for what happened between `before` and `now`.
  /** @param {number} before @param {number} now */
  function mapEvents(before, now) {
    if (!mapSounds) return;
    /** @type {Record<string, Seg>} */
    const C = mapSounds.clips || {}, at = (/** @type {{t: number}} */ e) => e.t > before && e.t <= now;
    for (const k of fight.kills) if (at(k)) playMapSound(C.kill, 0.4);
    fight.announcer = fight.announcer || announcerLines(fight);
    for (const a of fight.announcer) if (at(a)) announce(a.line);
    const hellbent = trace && trace.build && (trace.build.augments || []).some((a) => a.key === "hellbent");
    if (hellbent) for (const e of fight.marks) if (e.k === "revive" && at(e)) playMapSound(C.revive, 0.8);
    for (const w of fight.poros) {
      if (at(w)) playMapSound(C.poro, 0.45);
      if (w.f && at({ t: w.t + (w.fl || 0) })) playMapSound(C.porohit, 0.6);
    }
  }
  // The fight's end: defeat when you fell, else victory (as the win haptic).
  function mapEnd() {
    if (mapSounds) announce(fight.death ? "defeat" : "victory");
  }

  function syncSound() {
    if (gestured) requestSounds();
    video.muted = !(soundOn && gestured) || masterVolume === 0;
    video.volume = masterVolume;
    for (const a of voices) if (!a.paused) a.volume = Math.min(a.volume, masterVolume);
    if (!soundOn) for (const a of voices) a.pause();
    syncAmbience();
    const b = $("sound");
    b.title = soundOn ? T("Sound on") : T("Sound off");
    b.setAttribute("aria-pressed", String(soundOn));
  }
  for (const type of ["pointerdown", "keydown"])
    window.addEventListener(type, () => { if (!gestured) { gestured = true; unlockVoices(); audioCtx(); syncSound(); requestSounds(); } }, { capture: true });

  // ---------- ability clips ----------
  const video = $("video");
  /** @type {{slot: string | null, start: number, end: number, startedAt: number}} */
  const clipState = { slot: null, start: 0, end: 0, startedAt: 0 };
  function setupClip() {
    const local = index.local_clips && champ.clip;
    $("fallback").hidden = true;
    if (local) video.src = DATA + "clips/" + champ.id + ".mp4";
    else video.removeAttribute("src");
    showCaption("Q");
    video.pause();
    if (!modelMode) $("clipNote").textContent = T("Each cast plays the official preview of that ability. Click an ability to watch it again.");
  }
  /** @param {string} slot */
  function showCaption(slot) {
    $("clipChip").textContent = slot;
    $("clipChip").style.background = SLOT_COLORS[slot];
    $("clipName").textContent = (champ.spells && champ.spells[slot]) || slot;
    for (const b of document.querySelectorAll(".ab")) b.classList.toggle("lit", /** @type {HTMLElement} */ (b).dataset.slot === slot);
  }
  /** @param {string} slot */
  function playClip(slot) {
    showCaption(slot);
    clipState.slot = slot;
    clipState.startedAt = performance.now();
    const fb = $("fallback");
    const showFallback = (/** @type {string} */ msg) => {
      fb.hidden = false; fb.textContent = "";
      const c = document.createElement("canvas"); c.width = c.height = 96; c.className = "big";
      paintIcon(c, champ.row, SLOT_COL[slot], 96);
      const p = document.createElement("div"); p.textContent = msg;
      fb.append(c, p);
    };
    if (index.local_clips) {
      const seg = champ.clip && champ.clip[slot];
      if (!seg) { video.pause(); showFallback(T("There's no preview clip for this ability.")); return; }
      fb.hidden = true;
      clipState.start = seg[0]; clipState.end = seg[0] + seg[1] - 0.05;
      video.currentTime = seg[0];
    } else {
      video.pause(); showFallback(T("There's no preview clip for this ability."));
      return;
    }
    video.playbackRate = 1;
    const p = video.play();
    if (p && p.catch) p.catch(() => {});
  }
  video.addEventListener("timeupdate", () => { if (video.currentTime >= clipState.end) video.pause(); });
  // A new cast takes over the clip once the current one has had a moment, or at once for an ultimate.
  /** @param {string} slot */
  function maybeClip(slot) {
    if (modelMode || /** @type {HTMLElement} */ (document.querySelector(".clip")).hidden) { showCaption(slot); return; }
    const playedFor = (performance.now() - clipState.startedAt) / 1000;
    const busy = clipState.slot && !video.paused && playedFor < 1.2;
    if (!busy || (slot === "R" && clipState.slot !== "R")) playClip(slot);
  }

  /** @type {{slot: string, cd: HTMLCanvasElement & {fight?: SimFight, drawn?: number}, g: CanvasRenderingContext2D}[]} */
  let abButtons = [];  // the ability buttons' cooldown canvases, so a frame doesn't query the page
  function renderAbilities() {
    const box = $("abilities"); box.textContent = ""; abButtons = [];
    // The passive first, then Q, W, E and R with their cooldowns.
    for (const slot of "PQWER") {
      const b = document.createElement("button");
      b.type = "button"; b.className = "ab"; b.dataset.slot = slot;
      const name = (champ.spells || {})[slot] || (slot === "P" ? T("Passive") : "");
      b.title = slot === "P" ? name : T("{slot}: {name}. Click to see it.", { slot, name });
      const c = document.createElement("canvas"); c.width = c.height = 128;
      paintIcon(c, champ.row, SLOT_COL[slot], 128);
      const k = document.createElement("span"); k.className = "key"; k.textContent = slot; k.style.color = SLOT_COLORS[slot];
      b.append(c);
      if (slot !== "P") {
        const cd = document.createElement("canvas"); cd.width = cd.height = 128; cd.className = "cd";
        b.append(cd);
        abButtons.push({ slot, cd, g: /** @type {CanvasRenderingContext2D} */ (cd.getContext("2d")) });
        b.addEventListener("click", () => showAbility(slot));
      } else b.disabled = true;
      b.append(k);
      // The ability's cooldown with this build's ability haste, under its icon.
      const w = document.createElement("div"); w.className = "ab-wrap";
      const t = document.createElement("span"); t.className = "ab-cd"; t.dataset.slot = slot;
      w.append(b, t);
      box.append(w);
    }
    showCooldownTimes();
  }
  // Each ability's cooldown in this fight's build (older replays only have the base cooldown).
  /** @param {string} slot */
  function cooldownOf(slot) {
    const a = fight && fight.geo[slot];
    return a ? (a.build_cooldown !== undefined ? a.build_cooldown : a.cooldown) : null;
  }
  function showCooldownTimes() {
    for (const el of document.querySelectorAll("#abilities .ab-cd")) {
      const cd = cooldownOf(/** @type {string} */ (/** @type {HTMLElement} */ (el).dataset.slot));
      el.textContent = cd ? T("{n} s", { n: cd < 10 ? cd.toFixed(1) : Math.round(cd) }) : "";
    }
  }
  /** @param {number} time */
  function drawCooldowns(time) {
    for (const { slot, cd, g } of abButtons) {
      let last = null, never = true;
      for (const c of fight.casts) { if (c.s !== slot) continue; never = false; if (c.t > time) break; last = c; }
      // Ready again after its cooldown, or sooner when the next cast came first (a reset).
      const len = cooldownOf(slot);
      const ready = last ? Math.min(last.next, len ? last.land + len : last.next) : 0;
      const p = never ? -1 : !last || time >= ready ? 2 : (time - last.t) / Math.max(0.01, ready - last.t);
      const left = p >= 0 && p <= 1 ? ready - time : 0;
      const key = fight === cd.fight ? Math.round(p * 200) * 1000 + Math.ceil(left * 10) : NaN;  // skip a redraw that wouldn't change it
      if (key === cd.drawn) continue;
      cd.drawn = key; cd.fight = fight;
      g.clearRect(0, 0, 128, 128);
      if (never) { g.fillStyle = "rgba(10,16,23,.7)"; g.fillRect(0, 0, 128, 128); continue; }
      if (p > 1) continue;
      g.fillStyle = "rgba(10,16,23,.65)";
      g.beginPath(); g.moveTo(64, 64); g.arc(64, 64, 100, -Math.PI / 2 + p * Math.PI * 2, Math.PI * 1.5); g.closePath(); g.fill();
      // Seconds until it's back, as in the game.
      g.font = "700 46px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.lineWidth = 6; g.strokeStyle = "rgba(0,0,0,.8)"; g.fillStyle = "#fff";
      const txt = left < 1 ? left.toFixed(1) : String(Math.ceil(left));
      g.strokeText(txt, 64, 66); g.fillText(txt, 64, 66);
    }
  }

  // ---------- side panels ----------
  /** Whether the enemies came in one after another (each at its own moment, as with one enemy per fight) rather than
   *  several together. They can overlap: the next one arrives on a schedule, not when the last falls.
   *  @param {SimFight} f */
  function oneByOne(f) {
    const at = f.events.filter((e) => e.k === "spawn").map((e) => e.t.toFixed(2));
    return new Set(at).size === at.length;
  }
  function renderBuild() {
    const b = $("build"); b.textContent = "";
    for (const it of trace.build.items) {
      const name = NAME("items", it.id, it.name), src = itemIcon(it.id);
      const chip = () => { const s = document.createElement("span"); s.textContent = name; return s; };
      if (!src) { b.append(chip()); continue; }
      const im = new Image(44, 44);
      im.className = "item"; im.src = src; im.alt = name; im.title = name; im.decoding = "async";
      im.onerror = () => im.replaceWith(chip());
      b.append(im);
    }
    if (trace.build.augments.length) { const br = document.createElement("div"); br.className = "break"; b.append(br); }
    for (const a of trace.build.augments) { const s = document.createElement("span"); s.className = "aug " + (a.rarity || ""); s.textContent = NAME("augments", a.id, a.name); b.append(s); }
    const sm = trace.summary, f = trace.fight;
    const has = mode !== "damage" && sm[MODES[mode].key] !== undefined;
    const st = [
      ...(has ? [[T("{mode} / fight", { mode: MODES[mode].label }), modeValue(mode, sm[MODES[mode].key])]] : []),
      [T("Average DPS"), Math.round(sm.mean_dps).toLocaleString()],
      [T("Time alive"), T("{n} s", { n: (sm.time_alive || 0).toFixed(1) })],
      [T("Kills / min"), sm.kills_per_minute.toFixed(1)],
      [T("This fight"), T("{n} s", { n: f.duration.toFixed(1) })],
      // One after another (a 1v1 replay brings its opponents in one by one, site review 2026-12-12: "vs 5 champions"
      // read as five at once) or several together.
      [f.team.length === 1 ? T("Enemy") : T("Enemies"), f.team.length === 1 ? enemyName(f.team[0]) : oneByOne(fight) ? T("{n} opponents, one after another", { n: f.team.length }) : T("vs {n} champions", { n: f.team.length })],
    ];
    const box = $("stats"); box.textContent = "";
    for (const [k, v] of st) {
      const d = document.createElement("div");
      const s = document.createElement("small"); s.textContent = k;
      const bb = document.createElement("b"); bb.textContent = v;
      d.append(s, bb); box.append(d);
    }
    // Many enemies: a strip of their icons (name on hover, in the label for screen readers) that folds after one row,
    // instead of a comma-separated wall of ~40 names (round 3 sweep, 2026-12-07).
    if (f.team.length > 1) box.append(enemyStrip(f.team));
  }
  /** @param {string} id */
  function enemyName(id) { return NAME("champions", id, (byId.get(String(id).toLowerCase()) || { name: id }).name); }
  /** @param {string[]} team */
  function enemyStrip(team) {
    const wrap = document.createElement("div"); wrap.className = "enemy-strip";
    const list = document.createElement("ul"); list.className = "enemy-icons";
    list.setAttribute("aria-label", team.map(enemyName).join(", "));
    for (const id of team) {
      const li = document.createElement("li");
      const c = document.createElement("canvas"); c.width = 48; c.height = 48;
      c.title = enemyName(id); c.setAttribute("role", "img"); c.setAttribute("aria-label", c.title);
      paintIcon(c, iconRow(id), 0, 48);
      li.append(c); list.append(li);
    }
    wrap.append(list);
    const more = document.createElement("button");
    more.type = "button"; more.className = "enemy-more"; more.setAttribute("aria-expanded", "false");
    more.textContent = T("Show all"); more.hidden = true;
    more.addEventListener("click", () => {
      const open = wrap.classList.toggle("open");
      more.setAttribute("aria-expanded", String(open));
      more.textContent = open ? T("Show less") : T("Show all");
    });
    wrap.append(more);
    // The toggle only when the icons need a second row.
    requestAnimationFrame(() => { more.hidden = list.scrollHeight <= list.clientHeight + 2; });
    return wrap;
  }
  /** @param {SimFrameState} s */
  function renderBars(s) {
    const box = $("bars");
    if (box.childElementCount !== trace.sources.length) {
      box.replaceChildren(); box.drawn = null;
      trace.sources.forEach((name, i) => {
        const row = document.createElement("div"); row.className = "bar";
        const label = document.createElement("span"); label.textContent = T(name);
        const fill = document.createElement("div"); fill.className = "fill";
        const bar = document.createElement("i"); bar.style.background = SOURCE_COLORS[i]; fill.append(bar);
        const v = document.createElement("b");
        row.append(label, fill, v); box.append(row);
      });
    }
    const max = Math.max(1, ...s.bySource);
    const key = s.bySource.map(Math.round).join();
    if (box.drawn === key) return;
    box.drawn = key;
    [...box.children].forEach((row, i) => {
      /** @type {HTMLElement} */ (row.querySelector("i")).style.width = (100 * s.bySource[i] / max).toFixed(1) + "%";
      /** @type {HTMLElement} */ (row.querySelector("b")).textContent = Math.round(s.bySource[i]).toLocaleString();
    });
  }

  // When embedded in the site (same origin), let it buzz and chime when you come out of the fight alive.
  /** @param {string} kind */
  function haptic(kind) {
    try { if (window.parent !== window) window.parent.postMessage({ type: "deeparam-haptic", kind }, location.origin); } catch {}
  }

  // ---------- the true 5v5 (?team=N) ----------
  // The Fight tab's 2v2, 3v3 and 5v5 presets run team.html (on the same page) with the engine's true 5v5 (--team5),
  // which sends its traced fight here ("deeparam-team-trace" messages): one shared fight in which every champion's
  // kit acts (README.md "True 5v5"). Every champion is drawn alike at the positions the engine recorded, your team
  // in blue and the enemies in red: models, ability effects and shapes, attacks, Health and shields, crowd control,
  // numbers and kills. Summoner spells aren't simulated, so none show. The 1v1 replay keeps its own path above.
  /** @type {SimTeamTrace | null} */
  let teamPending = null;
  let teamBooted = false;
  /** Your team, then the enemies: the feet ring, its soft glow (r,g,b) and the Health bar. */
  const SIDE_LOOK = [
    { ring: "#8fd3ff", soft: "143,211,255", bar: "#5fd38a" },
    { ring: "#f0605a", soft: "240,96,90", bar: "#f0605a" },
  ];
  /** A message to the page's other frames (team.html), when this page is embedded on the same origin. @param {unknown} msg */
  function toSiblings(msg) {
    if (window.parent === window) return;
    try {
      const frames = window.parent.frames;
      for (let i = 0; i < frames.length; i++) if (frames[i] !== window) frames[i].postMessage(msg, location.origin);
    } catch (e) { /* not same-origin */ }
  }
  if (TEAM) {
    document.documentElement.classList.add("team-mode");
    window.addEventListener("message", (e) => {
      if (e.origin !== location.origin || !e.data) return;
      // team.html's engine is running: draw less meanwhile, as while sim-panel.js runs (simBusy).
      if (e.data.type === "deeparam-team-busy") {
        if (e.data.on) document.documentElement.dataset.simBusy = "1";
        else delete document.documentElement.dataset.simBusy;
      }
      if (e.data.type !== "deeparam-team-trace" || typeof e.data.trace !== "string") return;
      /** @type {SimTeamTrace | null} */
      let tr = null;
      try { tr = JSON.parse(e.data.trace); } catch (x) { return; }
      if (!tr || tr.mode !== "team5" || !Array.isArray(tr.units) || !Array.isArray(tr.events)) return;
      if (teamBooted) loadTeam(tr); else teamPending = tr;
    });
  }
  // index.json is in (names, icons): show the fight that came meanwhile, else ask team.html for the one it has
  // (this page can load after it ran one, and loads again when Performance mode switches).
  function teamReady() {
    teamBooted = true;
    $("title").textContent = T("Teamfight");
    $("state").textContent = T("Simulating the teamfight…");
    if (teamPending) { loadTeam(teamPending); teamPending = null; }
    toSiblings({ type: "deeparam-team-ready" });
  }
  /** @param {SimTeamTrace} tr */
  function loadTeam(tr) {
    const tf = prepareTeam(tr);
    team = tf;
    tacc = null;
    t = 0; playing = true; shown.clear(); cam.x = null;
    showPlay(true);
    const n = [0, 1].map((side) => tf.units.filter((x) => x.side === side).length);
    $("title").textContent = n[0] + "v" + n[1];
    $("total").textContent = tf.duration.toFixed(1);
    $("state").textContent = "";
    const bars = $("bars");
    bars.replaceChildren(); bars.drawn = null;
    teamModels();
    trackKey = "";
    drawTrack();
    if (!started) { started = true; loadedAt = performance.now(); requestAnimationFrame(frame); }
  }
  // How long a dash takes on screen (s) and how far apart units sit (draw only).
  const TEAM_DASH = 0.2, TEAM_JITTER = 34;
  // Replays a dash or blink on a unit's track P. The engine moves the caster at once when the cast lands and writes a
  // "pos" there; on screen the unit slides from where it stood to that spot over the `dur` seconds before the landing
  // (cast at `t`, landing at `land`), or after it when the windup is too short. A blink (`dur` 0) jumps. `used` holds
  // the landings already placed, so two moves landing together (a dash, then an instant one) play one after the other.
  /** @param {SimTrackPoint[]} P @param {number} t @param {number} land @param {number} dur @param {Set<SimTrackPoint>} used */
  function teamDash(P, t, land, dur, used) {
    let i = 0;
    // Trace times are rounded to the millisecond.
    while (i < P.length && P[i].t < land - 0.003) i++;
    if (i >= P.length || P[i].t - land > 0.003) return;
    const at = P[i].t;
    let j = i;
    while (j + 1 < P.length && P[j + 1].t - at < 1e-6) j++;
    let from = i > 0 ? P[i - 1] : null;
    for (let q = i; q <= j; q++) if (used.has(P[q])) from = P[q];
    if (!from) return;
    let n = -1;
    for (let q = i; q <= j && n < 0; q++) if (!used.has(P[q]) && Math.hypot(P[q].x - from.x, P[q].y - from.y) >= 40) n = q;
    if (n < 0) return;
    const to = P[n], d = Math.max(dur, 0.001), end = { t: at, x: to.x, y: to.y };
    let start = Math.max(t, at - d), h = i;
    while (h > 0 && P[h - 1].t > start) {
      if (used.has(P[h - 1])) { from = P[h - 1]; start = from.t; break; }
      h--;
    }
    if (from.t >= at || (dur > 0 && at - start < d / 2)) {
      // Too little windup to slide into the landing: slide out of it instead.
      let k = n + 1;
      while (k < P.length && P[k].t <= at + d) k++;
      end.t = at + d;
      P.splice(i, k - i, { t: at, x: from.x, y: from.y }, end);
    } else P.splice(h, n - h + 1, { t: start, x: from.x, y: from.y }, end);
    used.add(end);
  }
  // A unit's owner: summons are 1000 + 100 x their owner's uid + n.
  const ownerOf = (/** @type {number} */ uid) => (uid >= 1000 ? Math.floor((uid - 1000) / 100) : uid);
  // Where a track of position samples is at `time` (between samples, in a straight line).
  /** @param {SimTrackPoint[]} P @param {number} time @returns {SimXY | null} */
  function trackAt(P, time) {
    if (!P.length) return null;
    let lo = 0, hi = P.length - 1;
    if (time <= P[0].t) return P[0];
    if (time >= P[hi].t) return P[hi];
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (P[mid].t <= time) lo = mid; else hi = mid; }
    const a = P[lo], b = P[hi], k = (time - a.t) / Math.max(1e-6, b.t - a.t);
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
  }

  // Sorts the shared trace into per-unit lookups, as prepare() does for one champion's fight.
  /** @param {SimTeamTrace} tr @returns {SimTeamFight} */
  function prepareTeam(tr) {
    /** @type {Map<number, SimTeamUnit>} */
    const byUid = new Map();
    const units = tr.units.map((x) => {
      /** @type {Record<string, SimTraceAbility>} */
      const geo = {};
      for (const a of x.abilities || []) geo[a.slot] = a;
      /** @type {SimTeamUnit} */
      const unit = { uid: x.uid, side: x.side === "enemy" ? 1 : 0, champ: x.champion, name: NAME("champions", x.champion, x.name),
        ranged: !!x.ranged, maxHp: x.max_hp, geo, totals: x.totals, pos: [], died: null, casts: [], attacks: [], focus: [], toggles: [] };
      byUid.set(x.uid, unit);
      return unit;
    });
    /** @type {SimTeamFight} */
    const f = { duration: tr.fight.duration, winner: tr.fight.winner, units, byUid, events: tr.events, casts: [], attacks: [], numbers: [],
      heals: [], shields: [], ecc: [], kills: [], procs: [], veils: [], summons: [], sattacks: [] };
    /** @type {Map<number, SimTeamSummon>} */
    const open = new Map();
    /** @type {(SimNumber & {o: number}) | null} */
    let lastNum = null;
    for (const ev of tr.events) {
      const o = ev.o === undefined ? -1 : ev.o, me = byUid.get(o);
      const e = /** @type {SimEvent} */ (ev);
      switch (e.k) {
        case "pos":
          for (let i = 0; i + 2 < e.p.length; i += 3) {
            const at = { t: e.t, x: e.p[i + 1], y: e.p[i + 2] }, un = byUid.get(e.p[i]);
            if (un) un.pos.push(at);
            else { const q = open.get(e.p[i]); if (q) q.pos.push(at); }
          }
          break;
        case "cast": if (me) { const c = /** @type {SimTeamCast} */ (ev); f.casts.push(c); me.casts.push(c); } break;
        case "attack": if (me) { const a = /** @type {SimTeamAttack} */ (ev); f.attacks.push(a); me.attacks.push(a); } break;
        case "focus": if (me) me.focus.push({ t: e.t, u: e.u }); break;
        case "toggle": if (me) me.toggles.push(e); break;
        case "proc": if (me) f.procs.push(/** @type {SimEvProc & {o: number}} */ (ev)); break;
        case "ecc": f.ecc.push(/** @type {SimEvEcc & {o: number}} */ (ev)); break;
        case "kill": f.kills.push(/** @type {SimEvKill & {o: number}} */ (ev)); break;
        case "death": if (me && me.died === null) me.died = e.t; break;
        case "heal": {
          // Healing on a champion pops up as one number per half second.
          let last = null;
          for (let i = f.heals.length - 1; i >= 0 && !last; i--) if (f.heals[i].u === o) last = f.heals[i];
          if (last && e.t - last.t < 0.5) last.a += e.a || 0; else if (me) f.heals.push({ t: e.t, u: o, a: e.a || 0 });
          break;
        }
        case "shield": if (me) f.shields.push({ t: e.t, u: o, a: e.a, l: e.l || 1 }); break;
        case "veil": f.veils.push({ u: e.u === undefined ? o : e.u, x: e.x, t: e.t, a: e.a }); break;
        case "unveil": {
          const u = e.u === undefined ? o : e.u;
          for (const v of f.veils) if (v.u === u && (v.x === "invisible" || v.x === "camouflage") && v.t <= e.t && e.t < v.a) v.a = e.t;
          break;
        }
        case "summon": {
          /** @type {SimTeamSummon} */
          const q = { u: e.u, o, x: e.x, t: e.t, end: e.a !== undefined && e.a > 0 ? e.t + e.a : Infinity, at: { x: e.ax, y: e.ay }, pos: [] };
          f.summons.push(q); open.set(e.u, q);
          break;
        }
        case "unsummon": for (const q of f.summons) if (q.u === e.u && q.t <= e.t) q.end = Math.min(q.end, e.t); break;
        case "sattack": f.sattacks.push(e); break;
        case "damage": {
          if (!byUid.has(e.u)) break;
          // Ticks landing together on one champion merge, so numbers stay readable.
          if (lastNum && lastNum.u === e.u && lastNum.x === e.x && lastNum.o === o && e.t - lastNum.t < 0.12) lastNum.a += e.a || 0;
          else { lastNum = { t: e.t, u: e.u, x: e.x, a: e.a || 0, src: e.src, o }; f.numbers.push(lastNum); }
          break;
        }
      }
    }
    // The fallen as the fight's own list says, for a champion whose death event is missing.
    for (const d of tr.fight.deaths || []) { const un = byUid.get(d.u); if (un && un.died === null) un.died = d.t; }
    for (const un of units) {
      // Dashes and blinks (draw only): the engine moves the caster at once and writes a "pos" where it lands.
      /** @type {Set<SimTrackPoint>} */
      const used = new Set();
      for (const c of un.casts) { const g = un.geo[c.s]; if (g && g.move) teamDash(un.pos, c.t, c.t + (c.a || 0), g.move === "dash" ? TEAM_DASH : 0, used); }
      // A small fixed offset per unit (draw only), so champions pressed to the same lane edge don't stack.
      const jx = TEAM_JITTER * Math.cos(un.uid * 2.39996), jy = TEAM_JITTER * Math.sin(un.uid * 2.39996);
      for (const q of un.pos) {
        q.x += jx;
        const y = q.y + jy, edge = Math.sign(q.y || 1) * LANE;
        q.y = Math.abs(y) > LANE ? 2 * edge - y : y;
      }
    }
    for (const un of units) {
      // Each slot's next cast, when it lands and which cast of the slot it is (castWindow, the cooldown-free poses).
      /** @type {Record<string, SimTeamCast[]>} */
      const bySlot = {};
      for (const c of un.casts) (bySlot[c.s] = bySlot[c.s] || []).push(c);
      for (const list of Object.values(bySlot))
        list.forEach((c, i) => { c.next = i + 1 < list.length ? list[i + 1].t : f.duration; c.land = c.t + (c.a || 0); c.n = i; });
      for (const c of un.casts) {
        c.from = trackAt(un.pos, c.land) || { x: 0, y: 0 };
        const g = un.geo[c.s];
        if (c.x === "line" && g && g.speed > 0 && c.ax !== undefined)
          c.life = Math.max(0.6, (g.range || Math.hypot(c.ax - c.from.x, c.ay - c.from.y)) / g.speed + 0.3 - (c.fl || 0));
      }
      // A ranged attack's missile flies distance / speed and lands as the hit does.
      for (const a of un.attacks) {
        let fly = 0;
        if (un.ranged) {
          const p = trackAt(un.pos, a.t), q = byUid.get(a.u), qp = q ? trackAt(q.pos, a.t) : null;
          fly = p && qp ? Math.min(0.6, Math.max(0.05, Math.hypot(qp.x - p.x, qp.y - p.y) / ATTACK_MISSILE)) : 0.18;
        }
        a.fly = fly;
        a.start = a.t - fly - (a.a || 0.3);
      }
      un.attacks.forEach((a, i) => { a.n = i; a.span = i + 1 < un.attacks.length ? un.attacks[i + 1].start - a.start : Infinity; });
    }
    // Numbers on one champion close together stack upward and fly off to alternate sides; crits are tagged.
    /** @type {Map<number, SimNumber>} */
    const recent = new Map();
    for (const n of f.numbers) {
      const prev = recent.get(n.u);
      n.fan = prev && n.t - prev.t < 0.25 ? (/** @type {number} */ (prev.fan) + 1) % 4 : 0;
      n.side = prev ? -(/** @type {number} */ (prev.side)) : 1;
      recent.set(n.u, n);
    }
    for (const a of f.attacks) if (a.f) {
      const n = f.numbers.find((x) => x.u === a.u && x.o === a.o && Math.abs(x.t - a.t) < 1e-6 && x.src === 0);
      if (n) n.crit = true;
    }
    return f;
  }

  // Everyone's Health, shields and damage so far at `time`, kept between frames like stateAt's totals.
  /** @type {(SimTeamState & {fight: SimTeamFight, time: number, i: number}) | null} */
  let tacc = null;
  /** @param {SimTeamFight} tf @param {number} time @returns {SimTeamState} */
  function teamStateAt(tf, time) {
    if (!tacc || tacc.fight !== tf || time < tacc.time) {
      tacc = { fight: tf, time: 0, i: 0, hp: new Map(), sh: new Map(), dealt: new Map(), kills: [0, 0], damage: [0, 0] };
      for (const un of tf.units) { tacc.hp.set(un.uid, un.maxHp); tacc.sh.set(un.uid, 0); tacc.dealt.set(un.uid, 0); }
    }
    const A = tacc, ev = tf.events;
    for (; A.i < ev.length; A.i++) {
      const e = ev[A.i];
      if (e.t > time) break;
      const o = e.o === undefined ? -1 : e.o;
      if (e.k === "self" || e.k === "death") { if (A.hp.has(o)) { A.hp.set(o, e.hp); A.sh.set(o, e.sh || 0); } }
      else if (e.k === "damage") {
        if (A.hp.has(e.u)) A.hp.set(e.u, e.hp);
        const by = tf.byUid.get(ownerOf(o));
        if (by) { A.dealt.set(by.uid, (A.dealt.get(by.uid) || 0) + (e.a || 0)); A.damage[by.side] += e.a || 0; }
      } else if (e.k === "kill") {
        const un = tf.byUid.get(e.u);
        if (un) { A.hp.set(un.uid, 0); A.kills[1 - un.side]++; }
      }
    }
    A.time = time;
    return A;
  }
  // A unit's shield now: the last sample's, unless every shield on it has run out since.
  /** @param {SimTeamFight} tf @param {SimTeamState} s @param {number} uid @param {number} time */
  function teamShield(tf, s, uid, time) {
    const sh = s.sh.get(uid) || 0;
    return sh > 0 && tf.shields.some((q) => q.u === uid && q.t <= time && time < q.t + q.l) ? sh : 0;
  }
  // The crowd control holding a champion at `time` (the one that ends last).
  /** @param {SimTeamFight} tf @param {number} uid @param {number} time */
  function teamCc(tf, uid, time) {
    /** @type {SimEvEcc | null} */
    let best = null;
    for (const c of tf.ecc) {
      if (c.t > time) break;
      if (c.u === uid && time < c.a && (!best || c.a > best.a)) best = c;
    }
    return best;
  }
  // The state a champion is in (stasis, untargetable, stealth...), strongest first.
  /** @param {SimTeamFight} tf @param {number} uid @param {number} time @returns {string | null} */
  function teamVeil(tf, uid, time) {
    let best = null;
    for (const v of tf.veils) {
      if (v.t > time) break;
      if (v.u === uid && time < v.a && (best === null || VEIL_RANK.indexOf(v.x) < VEIL_RANK.indexOf(best))) best = v.x;
    }
    return best;
  }
  // Which animation a champion plays at `time`, from its own casts, attacks, crowd control and kills (as myAnim).
  /** @param {SimTeamFight} tf @param {SimTeamUnit} un @param {number} time @returns {SimAnim} */
  function teamAnim(tf, un, time) {
    if (un.died !== null && time >= un.died) return { role: "death", t: time - un.died, loop: false };
    const key = "u" + un.uid;
    /** @type {SimTeamCast | null} */
    let cast = null;
    for (const c of un.casts) { if (c.t > time) break; cast = c; }
    if (cast && time - cast.t < castWindow(key, cast))
      return { role: cast.s, t: time - cast.t, loop: false, n: cast.n, free: time - cast.t > (cast.a || 0.25) + (cast.l || 0) + 0.1 };
    const held = teamCc(tf, un.uid, time);
    const pose = held && ccPose(held.x, time - held.t, held.a - held.t);
    if (pose) return pose;
    /** @type {SimTeamAttack | null} */
    let atk = null;
    for (const a of un.attacks) { if (a.start > time) break; atk = a; }
    if (atk) {
      const role = atk.f ? "crit" : "attack", age = time - atk.start;
      const M = window.Models3D && window.Models3D.ok ? window.Models3D : null;
      const len = (M && M.castLength(key, role, atk.n)) || (atk.a || 0.3) + 0.45;
      const fit = Math.min(len, atk.span);
      if (age < fit) return { role, t: age * (len / fit), loop: false, n: atk.n, free: age > (atk.a || 0.3) + atk.fly + 0.1 };
    }
    // A takedown: a laugh, taunt or joke (in turn) after the target falls.
    let kn = 0;
    /** @type {SimEvKill | null} */
    let kill = null;
    for (const k of tf.kills) { if (k.t > time) break; if (k.o === un.uid) { kill = k; kn++; } }
    if (kill && time - kill.t > CHEER_DELAY && time - kill.t < CHEER_DELAY + CHEER_FOR)
      return { role: CHEERS[(kn - 1) % CHEERS.length], t: time - kill.t - CHEER_DELAY, loop: false, free: true };
    return { role: "idle", t: time + un.uid * 0.7, loop: true, base: true };
  }
  // The camera: the game's own zoom, on everyone standing when they all fit, else on the middle of the crowd.
  /** @param {number} W @param {number} H @param {SimXY[]} pts @param {number} dt @param {number} rate */
  function teamCamera(W, H, pts, dt, rate) {
    /** @type {SimCamView} */
    const v = { x: 0, y: 0, d: GCAM.zoomDefault, W, H };
    let want = { x: 650, y: 0 };
    if (pts.length) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, sx = 0, sy = 0;
      for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); sx += p.x; sy += p.y; }
      const clampY = (/** @type {number} */ y) => Math.max(-LANE / 2, Math.min(LANE / 2, y));
      want = { x: (x0 + x1) / 2, y: clampY((y0 + y1) / 2) };
      v.x = want.x; v.y = want.y;
      const whole = fits(v, pts);
      camFit.all++; if (whole) camFit.fit++;
      if (!whole) want = { x: sx / pts.length, y: clampY(sy / pts.length) };
    }
    if (cam.x === null || dt <= 0 || dt > 0.5) { cam.x = want.x; cam.y = want.y; }
    else {
      const k = 1 - Math.exp(-dt * (rate || 1) * 3);
      cam.x += (want.x - cam.x) * k; cam.y += (want.y - cam.y) * k;
    }
    v.x = cam.x; v.y = cam.y;
    cam.d = v.d;
    return makeView(v);
  }

  // One frame of the true 5v5: the clock, the casts' and deaths' sounds, the arena, the track and the bars.
  /** @param {number} dt */
  function teamFrame(dt) {
    const tf = /** @type {SimTeamFight} */ (team);
    const before = t;
    if (playing && !dragging) {
      t = Math.min(tf.duration, t + dt * speed);
      if (t >= tf.duration) {
        playing = false; showPlay(false);
        if (before < tf.duration) {
          if (tf.winner === "ally") haptic("win");
          if (mapSounds && tf.winner !== "none") announce(tf.winner === "ally" ? "victory" : "defeat");
        }
      }
      const champOf = (/** @type {number} */ uid) => { const un = tf.byUid.get(uid); return un ? byId.get(un.champ.toLowerCase()) : undefined; };
      // Your champion's casts loudest, everyone else's softer.
      for (const c of tf.casts) if (c.t > before && c.t <= t) playSound(champOf(c.o), c.s, c.o === 0 ? 0.8 : 0.35);
      for (const k of tf.kills) if (k.t > before && k.t <= t) {
        playSound(champOf(k.u), "D", 0.6);
        if (mapSounds) playMapSound((mapSounds.clips || {}).kill, 0.4);
      }
    }
    syncAmbience();
    const s = drawTeam(tf, t, reduceMotion ? 0 : dt);
    drawPlayhead();
    renderTeamBars(tf, s);
    $("now").textContent = t.toFixed(1);
  }

  /** @param {SimTeamFight} tf @param {number} time @param {number} dt @returns {SimTeamState} */
  function drawTeam(tf, time, dt) {
    const dpr = resize();
    const W = arena.width, H = arena.height, u = W / dpr < 600 ? W / 760 : W / 1280;
    const s = teamStateAt(tf, time);
    // Everyone on the map: the standing, and the fallen for a moment (a model plays its death and fades).
    /** @type {Map<number, SimXY>} */
    const at = new Map();
    for (const un of tf.units) { const p = trackAt(un.pos, time); if (p) at.set(un.uid, p); }
    const up = (/** @type {SimTeamUnit} */ un) => un.died === null || time < un.died;
    const shownUnits = tf.units.filter((un) => at.has(un.uid) && (un.died === null || time < un.died + DEAD_FOR));
    const standing = shownUnits.filter(up);
    const view = teamCamera(W, H, standing.map((un) => /** @type {SimXY} */ (at.get(un.uid))), dt, playing ? speed : 1);
    curView = view;
    const scr = (/** @type {SimXY} */ p) => view.proj(p);
    const onMap = drawGround(view, W, H, dpr, u);
    const g = ctx;
    /** @type {Map<number, SimXY>} */
    const sp = new Map();
    for (const [uid, p] of at) sp.set(uid, scr(p));
    // Summons out now: where the owner's positions put them (else where they were summoned); Viego's souls drift
    // into him.
    /** @type {{q: SimTeamSummon, p: SimXY, role: string, t: number, alpha: number}[]} */
    const summons = [];
    for (const q of tf.summons) {
      const soul = q.x === "viegosoul", end = soul ? q.t + SOUL_FOR : Math.min(q.end, tf.duration);
      if (time < q.t || time > end + (soul ? 0 : SUMMON_FADE)) continue;
      let p = scr(trackAt(q.pos, time) || q.at), role = "idle", age = time - q.t, alpha = 1;
      if (soul) {
        const k = Math.max(0, Math.min(1, (age - 0.4) / 0.5)), to = sp.get(q.o);
        if (to) p = { x: p.x + (to.x - p.x) * k, y: p.y + (to.y - p.y) * k };
        role = "respawn"; alpha = 1 - k;
      } else if (time > end) { role = "death"; age = time - end; alpha = Math.max(0, 1 - age / SUMMON_FADE); }
      else if (age < SUMMON_ENTER) role = "respawn";
      else {
        /** @type {SimEvSattack | null} */
        let hit = null;
        for (const a of tf.sattacks) { if (a.t > time) break; if (a.by === q.u) hit = a; }
        if (hit && time - hit.t < 0.6) { role = "attack"; age = time - hit.t; }
      }
      sp.set(q.u, p);
      summons.push({ q, p, role, t: age, alpha });
    }
    const posOf = (/** @type {number} */ uid) => sp.get(uid) || { x: W / 2, y: H / 2 };
    const r = 30 * u;  // portrait radius (Performance mode)
    const M = window.Models3D && window.Models3D.ok ? window.Models3D : null;
    const FX = M && M.effects;
    /** @type {SimVfxPart[]} */
    const fx = [];
    if (onMap && FX && FX.has("map", "Relic"))
      for (const p of RELICS) fx.push({ champ: "map", slot: "Relic", role: "area", t: 3 + time, at: scr(p), dur: 1e6, h: 0 });

    // Toggles: a slowly turning ring around the champion while switched on.
    for (const un of standing) {
      /** @type {SimEvToggle | null} */
      let on = null;
      for (const e of un.toggles) { if (e.t > time) break; on = e.f ? e : null; }
      if (!on) continue;
      const p = posOf(un.uid), rad = Math.max(20 * u, (on.a || 300) * kAt(p)), col = SLOT_COLORS[on.s] || "#fff";
      g.save();
      g.strokeStyle = col; g.globalAlpha = 0.5; g.lineWidth = 2.5 * u; g.setLineDash([10 * u, 8 * u]); g.lineDashOffset = -time * 30 * u;
      g.beginPath(); g.ellipse(p.x, p.y, rad, rad * FLOOR_TILT, 0, 0, Math.PI * 2); g.stroke();
      g.restore();
    }

    // Every champion's casts: the game's effects where the champion has them (3D), else the shapes to scale.
    for (const c of tf.casts) {
      if (c.t > time) break;
      const un = tf.byUid.get(c.o);
      if (!un) continue;
      const fxOn = !!(FX && c.from && FX.has(un.champ, c.s));
      if (fxOn && FX) castEffects(fx, FX, c, time, scr, posOf, { id: un.champ, geo: un.geo, ecc: tf.ecc, self: un.uid });
      const age = time - c.land - (c.fl || 0), life = c.life || 0.6;
      if (age > life && !(c.l && time < c.land + c.l)) continue;
      const col = SLOT_COLORS[c.s] || "#fff", me = posOf(un.uid);
      const ring = (M && M.actors.has("u" + un.uid) ? 22 : r / u + 8) * u;
      if (time < c.land || (c.l && time < c.land + c.l)) {
        // Wind-up (filling) and channel (emptying) rings around the caster.
        const p = time < c.land ? (time - c.t) / Math.max(0.05, c.a || 0.05) : 1 - (time - c.land) / /** @type {number} */ (c.l);
        g.strokeStyle = col; g.lineWidth = 3 * u;
        if (time >= c.land) g.setLineDash([6 * u, 5 * u]);
        g.beginPath(); g.arc(me.x, me.y, ring, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); g.stroke();
        g.setLineDash([]);
      }
      if (age > life || fxOn) continue;
      const to = c.u !== undefined && c.u >= 0 ? posOf(c.u) : null;
      if (c.from && ["line", "circle", "cone", "self", "terrain"].includes(c.x)) drawShape(g, c, time, col, scr, u, un.geo, un.champ);
      else if (to && c.x === "aoe") {
        if (age > -0.1) {
          const p = ease((age + 0.1) / 0.5), rad = (30 + 110 * p) * u;
          g.strokeStyle = col; g.globalAlpha = 1 - p * 0.9; g.lineWidth = 5 * u;
          g.beginPath(); g.ellipse(to.x, to.y, rad, rad * FLOOR_TILT, 0, 0, Math.PI * 2); g.stroke();
          g.globalAlpha = 1;
        }
      } else if (to) {
        // Aimed at a champion: a bolt from the caster to the target, landing as the hit does.
        const fly = Math.max(0.15, c.fl || 0.2), k = 1 + age / fly;
        if (k > 0 && k <= 1) {
          g.fillStyle = col;
          g.beginPath(); g.arc(me.x + (to.x - me.x) * k, me.y + (to.y - me.y) * k - 30 * u, 8 * u, 0, Math.PI * 2); g.fill();
        }
      }
      if (to && !c.f && age > 0 && age < 0.6) floatText(overlay, T("MISS"), to.x, to.y - 70 * u - age * 40 * u, 1 - age / 0.6, "#c9d6e2", 16 * u);
    }

    // Models (3D) where they're loaded, posed from each champion's own timeline.
    /** @type {Record<string, SimPoint>} */
    let heads = {};
    /** @type {{k: number, a: SimXY, b: SimXY}[]} */
    const blinks = [];
    if (M) {
      const pace = (/** @type {SimXY | null} */ v) => (v ? Math.hypot(v.x, v.y) : 0);
      /** @param {SimTrackPoint[]} P */
      const velocity = (P) => {
        const a = trackAt(P, time - 0.15), b = trackAt(P, time + 0.15);
        return a && b ? { x: (b.x - a.x) / 0.3, y: (b.y - a.y) / 0.3 } : null;
      };
      /** @param {SimAnim} anim @param {SimXY | null} v */
      const runs = (anim, v) => { const k = pace(v); return k > 60 && (anim.role === "idle" || (!!anim.free && k < 1000)); };
      /** @param {SimXY | null} v @returns {SimAnim} */
      const runPose = (v) => pace(v) > 480
        ? { role: "haste", t: time, loop: true, rate: Math.min(2, Math.max(0.5, pace(v) / 480)) }
        : { role: "run", t: time, loop: true, rate: Math.min(2, Math.max(0.5, pace(v) / 345)) };
      /** @type {SimFighter[]} */
      const fighters = [];
      for (const un of shownUnits) {
        const p = posOf(un.uid), alive = up(un);
        const anim = teamAnim(tf, un, time), v = alive ? velocity(un.pos) : null, run = alive && runs(anim, v);
        // Facing: where it runs, else its target, else the nearest enemy standing.
        /** @type {SimXY | null} */
        let face = null;
        if (run && v) face = screenDir(p, v);
        else if (alive) {
          let focus = -1;
          for (const fe of un.focus) { if (fe.t > time) break; focus = fe.u; }
          const tu = tf.byUid.get(focus);
          let to = tu && up(tu) ? sp.get(tu.uid) : undefined;
          if (!to) {
            let best = Infinity;
            for (const o of standing) if (o.side !== un.side) {
              const q = /** @type {SimXY} */ (sp.get(o.uid)), d = Math.hypot(q.x - p.x, q.y - p.y);
              if (d < best) { best = d; to = q; }
            }
          }
          if (to) face = { x: to.x - p.x, y: to.y - p.y };
        }
        const veil = alive ? teamVeil(tf, un.uid, time) : null;
        const gone = alive ? 0 : time - /** @type {number} */ (un.died);
        fighters.push({ key: "u" + un.uid, champ: un.champ, x: p.x, y: p.y, face: un.side ? -1 : 1, dir: face,
          alpha: Math.max(0, Math.min(1, (DEAD_FOR - gone) / 0.6)) * (veil ? VEIL_LOOK[veil][2] : 1),
          ...(run ? runPose(v) : anim) });
      }
      for (const q of summons) fighters.push({ key: "s" + q.q.u, champ: "summon:" + q.q.x, x: q.p.x, y: q.p.y, face: 1, alpha: q.alpha,
        role: q.role, t: q.t, loop: q.role === "idle" });
      // Knocked up into the air: raised off the floor.
      for (const fi of /** @type {(SimFighter & {lift?: number})[]} */ (fighters)) if (fi.lift) fi.up = fi.lift * 100;
      if (FX) teamEffects(fx, FX, tf, time, posOf, standing);
      // A part on a champion ends when that champion falls; missiles and zones already out keep going.
      for (const q of fx) {
        if (q.on === undefined) continue;
        const on = tf.byUid.get(q.on), died = on ? on.died : null;
        if (died === null || died > time) continue;
        const end = died - (time - q.t);
        if (end < (q.kill !== undefined ? q.kill : q.dur)) q.kill = Math.max(0, end);
      }
      heads = M.frame(fighters, W, H, quality().s3d, fx);
      for (const k in heads) heads[k].y = Math.max(heads[k].y, 56 * dpr);
    }
    // Blinks: a flash where the caster leaves and where it lands.
    for (const c of tf.casts) {
      if (c.t > time) break;
      const un = tf.byUid.get(c.o);
      if (!un || !c.from || time - c.land > 0.3 || ((un.geo[c.s] && un.geo[c.s].move) || moveOf(un.champ, c.s)) !== "blink") continue;
      const was = trackAt(un.pos, c.t);
      if (was) blinks.push({ k: time - c.land, a: scr(was), b: scr(c.from) });
    }
    const og = overlay;
    og.setTransform(1, 0, 0, 1, 0, 0);
    og.clearRect(0, 0, W, H);
    for (const b of blinks) {
      if (b.k < 0 || b.k > 0.3) continue;
      og.globalAlpha = 1 - b.k / 0.3; og.strokeStyle = "#e9f3ff"; og.lineWidth = 2.5 * u;
      for (const p of [b.a, b.b]) { og.beginPath(); og.ellipse(p.x, p.y, (18 + b.k * 90) * u, (7 + b.k * 35) * u, 0, 0, Math.PI * 2); og.stroke(); }
    }
    og.globalAlpha = 1;

    // Ranged attacks: the missile leaves after the wind-up and lands as the hit does (the game's own where the
    // champion has it, drawn with the models).
    const mid = (/** @type {SimXY} */ p, /** @type {SimPoint | undefined} */ head) => (head ? p.y + (head.y - p.y) * 0.45 : p.y - 0.6 * r);
    for (const a of tf.attacks) {
      const age = time - a.t;
      if (age < -0.6) break;
      if (age >= 0 || age < -a.fly) continue;
      const un = tf.byUid.get(a.o);
      if (!un || !un.ranged || !up(un)) continue;
      const roles = FX && FX.has(un.champ, "attack") ? FX.roles(un.champ, "attack") : null;
      if (roles && roles.missile) continue;
      const from = posOf(a.o), to = posOf(a.u), p = 1 + age / a.fly;
      const y0 = mid(from, heads["u" + a.o]), y1 = mid(to, heads["u" + a.u]);
      og.fillStyle = a.f ? "#ffd36b" : "#e9f3ff";
      og.beginPath(); og.arc(from.x + (to.x - from.x) * p, y0 + (y1 - y0) * p, (a.f ? 6 : 4) * u, 0, Math.PI * 2); og.fill();
    }

    // Every champion: a ring at the feet in its team's colour, its Health and shields, crowd control, the ability it
    // casts; in Performance mode its portrait.
    /** @type {Map<number, number>} */
    const numTop = new Map();
    for (const un of shownUnits) {
      const p = posOf(un.uid), look = SIDE_LOOK[un.side], alive = up(un), head = heads["u" + un.uid];
      const fade = alive ? 1 : Math.max(0, 1 - (time - /** @type {number} */ (un.died)) / DEAD_FOR);
      let d = shown.get(un.uid);
      const hpNow = s.hp.get(un.uid) || 0;
      if (!d) { d = { x: p.x, y: p.y, hp: hpNow }; shown.set(un.uid, d); }
      d.hp = d.hp === undefined || dt <= 0 || dt > 0.5 ? hpNow : d.hp + (hpNow - d.hp) * (1 - Math.exp(-dt * 12));
      const frac = Math.max(0, d.hp) / un.maxHp, shield = alive ? teamShield(tf, s, un.uid, time) / un.maxHp : 0;
      const held = alive ? teamCc(tf, un.uid, time) : null, veil = alive ? teamVeil(tf, un.uid, time) : null;
      const you = un.uid === 0;
      /** @type {SimTeamCast | null} */
      let cast = null;
      if (alive) for (const c of un.casts) { if (c.t > time) break; if (time - c.t < 1.1) cast = c; }
      const bw = (you ? 70 : 60) * u;
      let barY, cx;
      if (head) {
        const hb = Math.max(6 * u, hitboxOf(un.champ) * kAt(p));
        g.globalAlpha = fade;
        footShadow(g, p.x, p.y, hb * 1.15, look.soft);
        g.strokeStyle = alive ? look.ring : "rgba(120,120,120,.6)"; g.lineWidth = (you ? 3.5 : 2.5) * u;
        g.beginPath(); g.ellipse(p.x, p.y, hb, hb * FLOOR_TILT, 0, 0, Math.PI * 2); g.stroke();
        g.globalAlpha = 1;
        if (veil) veilRing(g, p.x, p.y, hb * 1.2, veil, u, null);
        cx = head.x; barY = head.y - 4 * u;
      } else {
        g.globalAlpha = fade;
        g.fillStyle = `rgba(${look.soft},.2)`;
        g.beginPath(); g.arc(p.x, p.y, r + 5 * u, 0, Math.PI * 2); g.fill();
        if (!alive && extras()) g.filter = "grayscale(1) brightness(.6)";
        if (veil) g.globalAlpha *= VEIL_LOOK[veil][2];
        drawIcon(g, iconRow(un.champ), 0, p.x - r, p.y - r, r * 2, true);
        g.filter = "none"; g.globalAlpha = fade;
        g.strokeStyle = look.ring; g.lineWidth = (you ? 4 : 2.5) * u;
        g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.stroke();
        if (veil) veilRing(g, p.x, p.y, r + 7 * u, veil, u, null);
        if (!alive) {
          g.strokeStyle = "#f4f4f4"; g.lineWidth = 4 * u;
          g.beginPath(); g.moveTo(p.x - r * 0.55, p.y - r * 0.55); g.lineTo(p.x + r * 0.55, p.y + r * 0.55);
          g.moveTo(p.x + r * 0.55, p.y - r * 0.55); g.lineTo(p.x - r * 0.55, p.y + r * 0.55); g.stroke();
        }
        g.globalAlpha = 1;
        cx = p.x; barY = p.y - r - 14 * u;
      }
      if (you && alive) floatText(og, T("You"), p.x, p.y + (head ? 26 : r + 20) * u, 0.85, look.ring, 11 * u);
      if (!alive) continue;
      if (head) drawIcon(og, iconRow(un.champ), 0, cx - bw / 2 - 20 * u, barY - 6 * u, 16 * u, true);
      hpBar(og, cx - bw / 2, barY, bw, frac, frac < 0.3 && !un.side ? "#f0605a" : look.bar, shield);
      let top = barY - 6 * u;
      if (held) { ccBadge(og, cx, top, held.x, held.a - time, held.a - held.t, u); top -= 19 * u; }
      if (cast) {
        // The ability it's casting, over its head.
        const ic = 26 * u;
        og.globalAlpha = Math.max(0, Math.min(1, (1.1 - (time - cast.t)) / 0.3));
        drawIcon(og, iconRow(un.champ), SLOT_COL[cast.s] || 0, cx - ic / 2, top - ic, ic, false);
        og.strokeStyle = SLOT_COLORS[cast.s] || "#fff"; og.lineWidth = 2 * u;
        og.strokeRect(cx - ic / 2, top - ic, ic, ic);
        og.globalAlpha = 1;
        top -= ic + 4 * u;
      }
      numTop.set(un.uid, top - 6 * u);
    }

    // Summons in Performance mode (or while their model loads): their icon.
    for (const q of summons) {
      if (heads["s" + q.q.u]) continue;
      const rs = r * 0.6;
      g.globalAlpha = q.alpha;
      g.fillStyle = "rgba(143,211,255,.18)";
      g.beginPath(); g.arc(q.p.x, q.p.y, rs + 4 * u, 0, Math.PI * 2); g.fill();
      const im = summonIcon(q.q.x);
      if (im) { g.save(); g.beginPath(); g.arc(q.p.x, q.p.y, rs, 0, Math.PI * 2); g.clip(); g.drawImage(im, q.p.x - rs, q.p.y - rs, rs * 2, rs * 2); g.restore(); }
      const owner = tf.byUid.get(q.q.o);
      g.strokeStyle = owner ? SIDE_LOOK[owner.side].ring : "#8fd3ff"; g.lineWidth = 2 * u;
      g.beginPath(); g.arc(q.p.x, q.p.y, rs, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 1;
    }

    // Damage numbers on whoever takes them.
    for (const n of tf.numbers) {
      const age = time - n.t;
      if (age < 0) break;
      // Ticks under 10 stay out: with ten champions they would bury the hits that matter.
      if (age > 0.9 || n.a < 10) continue;
      const p = posOf(n.u), head = heads["u" + n.u];
      const baseY = (numTop.get(n.u) ?? (head ? head.y - 20 * u : p.y - r - 26 * u)) - (n.fan || 0) * 14 * u;
      const fl = floating(n.crit ? FLOAT.crit : FLOAT.hit, age, n.side || 1, n.t * 997 + n.u, u * 0.85);
      if (!fl) continue;
      gameNumber(og, Math.round(n.a).toString(), (head ? head.x : p.x) + fl.dx, baseY - fl.dy, fl.alpha,
        FLOAT_COLORS[n.x] || FLOAT_COLORS.true, fl.size, n.crit ? CRIT_ICONS[n.x] : null);
    }
    // Healing (green) and shields (white) on each champion.
    for (const h of tf.heals) {
      const age = time - h.t;
      if (age < 0) break;
      if (age > 1 || h.a < 5) continue;
      const p = posOf(h.u), head = heads["u" + h.u], top = head ? head.y - 24 * u : p.y - r - 30 * u;
      const fl = floating(FLOAT.heal, age, 1, h.t * 997 + h.u, u * 0.85);
      if (fl) gameNumber(og, "+" + Math.round(h.a), (head ? head.x : p.x) + 36 * u + fl.dx, top + 28 * u - fl.dy, fl.alpha, FLOAT_COLORS.heal, fl.size * 0.8);
    }
    for (const q of tf.shields) {
      const age = time - q.t;
      if (age < 0) break;
      if (age > 1 || q.a < 20) continue;
      const p = posOf(q.u), head = heads["u" + q.u], top = head ? head.y - 24 * u : p.y - r - 30 * u;
      floatText(og, T("+{n} shield", { n: Math.round(q.a) }), (head ? head.x : p.x) - 36 * u, top - age * 45 * u, 1 - age, "#eef3f8", 12 * u);
    }
    // Kills: a burst where the champion falls; executes say so.
    for (const k of tf.kills) {
      const age = time - k.t;
      if (age < 0) break;
      if (age > 0.9) continue;
      const p = posOf(k.u), head = heads["u" + k.u], y = head ? head.y : p.y - r;
      if (extras() && age < 0.5) {
        og.globalAlpha = 1 - age / 0.5; og.strokeStyle = k.f ? "#ff5a4f" : "#ffd36b"; og.lineWidth = 4 * u;
        og.beginPath(); og.ellipse(p.x, p.y, (30 + age * 160) * u, (12 + age * 60) * u, 0, 0, Math.PI * 2); og.stroke();
        og.globalAlpha = 1;
      }
      floatText(og, k.f ? T("EXECUTED") : T("KILL"), p.x, y - 30 * u - age * 30 * u, 1 - age / 0.9, k.f ? "#ff5a4f" : "#ffd36b", (k.f ? 17 : 15) * u);
    }

    $("kills").textContent = s.kills[0] + " – " + s.kills[1];
    $("dmg").textContent = Math.round(s.damage[0]).toLocaleString() + " – " + Math.round(s.damage[1]).toLocaleString();
    $("modeHud").hidden = true;
    const over = time >= tf.duration - 1e-6;
    $("state").textContent = !over ? "" : tf.winner === "ally" ? T("Your team wins") : tf.winner === "enemy" ? T("Enemy team wins") : T("Draw");
    return s;
  }

  // The game's effects for the rest of the fight (3D): every champion's attacks (missile, hit, crit) and on-hit
  // passive, and the stun's swirl over whoever a stun holds.
  /** @param {SimVfxPart[]} out @param {Effects} FX @param {SimTeamFight} tf @param {number} time @param {(uid: number) => SimXY} posOf @param {SimTeamUnit[]} standing */
  function teamEffects(out, FX, tf, time, posOf, standing) {
    const live = new Set(standing.map((un) => un.uid));
    for (const a of tf.attacks) {
      if (a.t - a.fly > time) break;
      if (time - a.t > 1.5 || !live.has(a.o)) continue;
      const un = /** @type {SimTeamUnit} */ (tf.byUid.get(a.o));
      const atk = FX.has(un.champ, "attack") && FX.roles(un.champ, "attack");
      if (!atk) continue;
      const from = posOf(a.o), to = posOf(a.u), dir = { x: to.x - from.x, y: to.y - from.y };
      if (atk.missile && a.fly > 0) out.push({ champ: un.champ, slot: "attack", role: "missile", t: time - (a.t - a.fly), from, to, dur: a.fly, kill: a.fly, dir, h: 100 });
      const hit = a.f && atk.crit ? "crit" : "hit";
      if (atk[hit]) out.push({ champ: un.champ, slot: "attack", role: hit, t: time - a.t, at: to, src: from, dir, dur: 0.4, h: 0, on: a.u });
    }
    for (const pr of tf.procs) {
      if (pr.t > time) break;
      if (time - pr.t > 1.5) continue;
      const un = tf.byUid.get(pr.o), pas = un && FX.has(un.champ, "P") && FX.roles(un.champ, "P");
      if (un && pas) out.push({ champ: un.champ, slot: "P", role: pas.hit ? "hit" : "buff", t: time - pr.t, at: posOf(pr.u), dur: 0.6, h: 0, on: pr.u });
    }
    if (FX.has("cc", "stun"))
      for (const c of tf.ecc) {
        if (c.t > time) break;
        if (c.x === "stun" && time < c.a && live.has(c.u))
          out.push({ champ: "cc", slot: "stun", role: "buff", t: time - c.t, at: posOf(c.u), dur: c.a - c.t, kill: c.a - c.t, h: 190, on: c.u });
      }
  }

  // The track under the arena: each team's Health (a share of its maximum) over the fight, and who goes down when.
  /** @param {CanvasRenderingContext2D} tg @param {SimTeamFight} tf @param {number} W @param {number} H @param {number} dpr */
  function teamTrack(tg, tf, W, H, dpr) {
    const X = (/** @type {number} */ s) => (s / tf.duration) * W;
    tg.clearRect(0, 0, W, H);
    tg.fillStyle = "#14171b"; tg.fillRect(0, 0, W, H);
    const max = [0, 0];
    /** @type {Map<number, number>} */
    const hp = new Map();
    for (const un of tf.units) { max[un.side] += un.maxHp; hp.set(un.uid, un.maxHp); }
    const total = [max[0], max[1]];
    /** @type {[number, number, number][]} */
    const pts = [[0, total[0], total[1]]];
    /** @param {number} uid @param {number} v */
    const set = (uid, v) => {
      const un = tf.byUid.get(uid);
      if (!un) return;
      total[un.side] += v - /** @type {number} */ (hp.get(uid));
      hp.set(uid, v);
    };
    for (const e of tf.events) {
      if (e.k === "self" || e.k === "death") set(e.o === undefined ? -1 : e.o, e.hp);
      else if (e.k === "damage") set(e.u, e.hp);
      else if (e.k === "kill") set(e.u, 0);
      else continue;
      pts.push([e.t, total[0], total[1]]);
    }
    for (const side of [0, 1]) {
      tg.strokeStyle = SIDE_LOOK[side].bar; tg.lineWidth = 1.5 * dpr; tg.beginPath();
      pts.forEach(([at, a, b], i) => {
        const y = H * (0.12 + 0.76 * (1 - Math.max(0, side ? b : a) / Math.max(1, max[side])));
        if (i) tg.lineTo(X(at), y); else tg.moveTo(X(at), y);
      });
      tg.lineTo(W, H * (0.12 + 0.76 * (1 - Math.max(0, side ? total[1] : total[0]) / Math.max(1, max[side]))));
      tg.stroke();
    }
    // Who goes down: a mark in the fallen's team colour.
    for (const un of tf.units) {
      if (un.died === null) continue;
      tg.fillStyle = SIDE_LOOK[un.side].ring;
      tg.fillRect(X(un.died) - dpr, un.side ? H * 0.5 : 0, 2 * dpr, H * 0.5);
      tg.fillStyle = "#f4f4f4";
      tg.beginPath(); tg.arc(X(un.died), un.side ? H * 0.88 : H * 0.12, 3 * dpr, 0, Math.PI * 2); tg.fill();
    }
  }

  // "Damage so far": every champion's damage up to now, your team first.
  /** @param {SimTeamFight} tf @param {SimTeamState} s */
  function renderTeamBars(tf, s) {
    const box = $("bars");
    if (box.childElementCount !== tf.units.length) {
      box.replaceChildren(); box.drawn = null;
      for (const un of tf.units) {
        const row = document.createElement("div"); row.className = "bar";
        const label = document.createElement("span"); label.textContent = un.name;
        const fill = document.createElement("div"); fill.className = "fill";
        const bar = document.createElement("i"); bar.style.background = SIDE_LOOK[un.side].ring; fill.append(bar);
        const v = document.createElement("b");
        row.append(label, fill, v); box.append(row);
      }
    }
    const vals = tf.units.map((un) => s.dealt.get(un.uid) || 0);
    const key = vals.map(Math.round).join();
    if (box.drawn === key) return;
    box.drawn = key;
    const max = Math.max(1, ...vals);
    [...box.children].forEach((row, i) => {
      /** @type {HTMLElement} */ (row.querySelector("i")).style.width = (100 * vals[i] / max).toFixed(1) + "%";
      /** @type {HTMLElement} */ (row.querySelector("b")).textContent = Math.round(vals[i]).toLocaleString();
    });
  }

  // ---------- main loop ----------
  /** @param {number} now */
  function frame(now) {
    // Low quality, or a simulation running on a device with few cores (the engine's worker needs one of them):
    // about 30 frames a second (skip a screen refresh when the last frame was recent).
    const busy = simBusy();
    if ((lowQuality() || (busy && FEW_CORES)) && lastFrame && now - lastFrame < 28) { requestAnimationFrame(frame); return; }
    const dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0;
    if (lastFrame && playing && !document.hidden && !busy) watchSpeed(now, now - lastFrame, lastWork);
    lastFrame = now;
    window.replayFrames = (window.replayFrames || 0) + 1;
    if (team) teamFrame(dt);
    else if (fight) {
      const before = t;
      if (playing && !dragging) {
        t = Math.min(fight.duration, t + dt * speed);
        if (t >= fight.duration) { playing = false; showPlay(false); if (before < fight.duration && !fight.death) haptic("win"); if (before < fight.duration) mapEnd(); }
        // Clips for casts that started during this frame.
        let latest = null;
        for (const c of fight.casts) if (c.t > before && c.t <= t) latest = !latest || c.s === "R" ? c : latest;
        if (latest) maybeClip(latest.s);
        for (const c of fight.casts) if (c.t > before && c.t <= t) playSound(champ, c.s, 1);
        for (const [uid, list] of fight.enemyCasts)
          for (const c of list) if (c.t > before && c.t <= t) {
            const sp = fight.spawns.get(uid);
            playSound(sp && byId.get(String(sp.x).toLowerCase()), c.s, 0.45);
          }
        if (fight.death && fight.death.t > before && fight.death.t <= t) playSound(champ, "D", 1);
        for (const k of fight.kills) if (k.t > before && k.t <= t) {
          const sp = fight.spawns.get(k.u);
          playSound(sp && byId.get(String(sp.x).toLowerCase()), "D", 0.6);
        }
        mapEvents(before, t);
      }
      prefetchModels(t);
      syncAmbience();
      const s = drawArena(t, reduceMotion ? 0 : dt);
      drawPlayhead();
      drawCooldowns(t);
      renderBars(s);
      $("now").textContent = Math.min(t, fight.length).toFixed(1);
    }
    lastWork = performance.now() - now;
    requestAnimationFrame(frame);
  }
  // The page's own work in the last frame (ms), for watchSpeed.
  let lastWork = 0;
  // A simulation running in the engine's worker (sim-panel.js marks the page while it runs).
  const simBusy = () => document.documentElement.dataset.simBusy === "1";
  const FEW_CORES = (navigator.hardwareConcurrency || 4) <= 4;

  // ---------- controls ----------
  $("champ").addEventListener("change", () => { load($("champ").value); });
  $("rand").addEventListener("click", () => {
    const opts = $("champ").options;
    if (!opts.length) return;
    const pick = opts[Math.floor(Math.random() * opts.length)].value;
    $("champ").value = pick; load(pick);
  });
  // The site's Fight tab has its own Random at the top (components/SimFight.tsx): in 1v1 it picks a random champion
  // here; the team page (team.html) answers it in 2v2 to 5v5.
  window.addEventListener("message", (e) => {
    if (e.origin === location.origin && e.data && e.data.type === "deeparam-sim-random" && !TEAM) $("rand").click();
  });
  // The gear menu closes on a click outside it and on Escape.
  const setMenu = /** @type {HTMLDetailsElement | null} */ (document.getElementById("setMenu"));
  if (setMenu) {
    document.addEventListener("click", (e) => { if (setMenu.open && !setMenu.contains(/** @type {Node} */ (e.target))) setMenu.open = false; });
    setMenu.addEventListener("keydown", (e) => { if (e.key === "Escape" && setMenu.open) { setMenu.open = false; setMenu.querySelector("summary")?.focus(); } });
  }
  $("play").addEventListener("click", () => {
    const cur = team || fight;
    if (!cur) return;
    if (t >= cur.duration) { t = 0; shown.clear(); }
    playing = !playing;
    showPlay(playing);
    if (!playing) video.pause();
  });
  $("restart").addEventListener("click", () => { t = 0; shown.clear(); playing = true; showPlay(true); });
  $("speed").addEventListener("change", () => { speed = parseFloat($("speed").value); });
  $("sound").addEventListener("click", () => { soundOn = !soundOn; saveSound(); syncSound(); });
  syncSound();  // the button shows the saved setting from the start
  const volumeInput = $("volume");
  volumeInput.value = String(Math.round(masterVolume * 100));
  volumeInput.addEventListener("input", () => {
    masterVolume = Number(volumeInput.value) / 100;
    try { localStorage.setItem("replayVolume", String(masterVolume)); } catch (e) {}
    if (masterVolume > 0 && !soundOn) { soundOn = true; saveSound(); }
    syncSound();
  });
  document.addEventListener("keydown", (e) => {
    if (/** @type {HTMLElement} */ (e.target).tagName === "SELECT") return;
    if (e.code === "Space") { e.preventDefault(); $("play").click(); }
    else if (e.key === "ArrowRight" && (team || fight)) { t = Math.min((team || fight).duration, t + 1); shown.clear(); }
    else if (e.key === "ArrowLeft" && (team || fight)) { t = Math.max(0, t - 1); shown.clear(); }
    else if ("qwer".includes(e.key.toLowerCase()) && e.key.length === 1 && champ) showAbility(e.key.toUpperCase());
  });
  window.addEventListener("resize", drawTrack);

  // Full screen: the arena alone fills the screen, where the browser allows it (not on iPhones, which only
  // play videos full screen; there the taller phone arena has to do).
  const fsBtn = $("fullscreen"), arenaBox = /** @type {HTMLElement} */ (arena.parentElement);
  const fsNow = () => document.fullscreenElement || document.webkitFullscreenElement || null;
  if (fsBtn && (document.fullscreenEnabled || document.webkitFullscreenEnabled)) {
    fsBtn.hidden = false;
    fsBtn.addEventListener("click", () => {
      const p = fsNow() ? (document.exitFullscreen || document.webkitExitFullscreen).call(document)
        : (arenaBox.requestFullscreen || arenaBox.webkitRequestFullscreen).call(arenaBox);
      if (p && p.catch) p.catch(() => {});
    });
    const sync = () => {
      const on = fsNow() === arenaBox, label = on ? T("Exit full screen") : T("Full screen");
      fsBtn.setAttribute("aria-pressed", String(on)); fsBtn.title = label; fsBtn.setAttribute("aria-label", label);
    };
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
  }
})();
