// Teamfight page: pick both teams (1 to 5 champions each, and their builds), run the simulator's true 5v5
// (--team5: every champion's whole kit acting in one shared fight) in the Web Worker (sim-worker.js) and show who
// wins, how long it takes and who goes down when, with each champion's totals in the fight shown.
// team.html?size=2 is the 2v2 page: both teams fixed at two.
// On the site, the Fight tab shows the traced fight in the replay beside this page (full.html or index.html with
// ?team=N): each fight is posted to the page's other frames ("deeparam-team-trace"), and a replay that loads later
// asks for the last one ("deeparam-team-ready").
(() => {
  "use strict";
  /** @template {keyof SimTeamElements} K @param {K} id @returns {SimTeamElements[K]} */
  const $ = (id) => /** @type {SimTeamElements[K]} */ (/** @type {unknown} */ (document.getElementById(id)));
  const ICON = "/assets/cd/latest/plugins/rcp-be-lol-game-data/global/default/v1/champion-icons/";
  const TRIALS = 300;

  const FIXED = Math.min(5, Math.max(0, Number(new URLSearchParams(location.search).get("size")) || 0));
  /** @type {SimMeta | null} */
  let meta = null;
  let patch = "live", busy = false;
  /** @type {Map<string, {items: string[], augments: string[]}>} */
  const popular = new Map();  // champion id (lower case) -> {items, augments}
  // Each side's slots: {id, items, augs, custom}
  /** @typedef {"allies" | "foes"} Side */
  /** @type {Record<Side, SimTeamSlot[]>} */
  const teams = { allies: [], foes: [] };
  const sizes = { allies: FIXED || 5, foes: FIXED || 5 };
  // How often two champions play on the same team (replay-data/team-pairs.json): "key|key" -> share of games.
  /** @type {Map<string, number>} */
  const together = new Map();
  const pairsReady = fetch("replay-data/team-pairs.json?v=" + (window.REPLAY_VERSION || "0"))
    .then((r) => (r.ok ? r.json() : { pairs: [] }))
    .then((/** @type {{pairs: [number, number, number][]}} */ d) => { for (const [a, b, w] of d.pairs) together.set(a + "|" + b, w); })
    .catch(() => {});

  // ---------- worker ----------
  /** @type {Worker | null} */
  let worker = null;
  let nextId = 1;
  /** @type {Map<number, (r: SimWorkerResult) => void>} */
  const pending = new Map();
  /** @param {string[]} args @param {Record<string, number>} [model] @returns {Promise<SimWorkerResult>} */
  function call(args, model) {
    return new Promise((resolve) => {
      const id = nextId++;
      pending.set(id, resolve);
      /** @type {Worker} */ (worker).postMessage(model ? { id, args, model } : { id, args });
    });
  }
  // Fight to the ace (2026-12-07, the engine's model key team5_to_ace): 0 off, the default (a side may back off
  // before it's aced), 1 your team, 2 the enemy team, 3 both fight on until aced. Remembered on this device.
  const ACE_KEY = "deeparam-sim-to-ace";
  let toAce = 0;
  try { toAce = Math.min(3, Math.max(0, Number(localStorage.getItem(ACE_KEY)) || 0)); } catch (e) { /* storage blocked */ }
  /** @param {string} text @param {string} [kind] */
  function status(text, kind) {
    const el = $("status");
    el.textContent = text;
    el.className = "status" + (kind ? " " + kind : "");
  }
  const patchArgs = () => (patch === "pbe" ? ["--game-data", "data/pbe"] : []);
  // Realistic fights (the default) or Simple ones (plain calculation, the engine's realistic=0), the same pick
  // as the 1v1 page on this device. Shown only once the engine lists the "realistic" setting.
  const FIGHT_KEY = "deeparam-sim-fight";
  let fight = "realistic";
  try { if (localStorage.getItem(FIGHT_KEY) === "simple") fight = "simple"; } catch (e) { /* storage blocked */ }
  const fightSupported = () => !!meta && (meta.settings || []).some((x) => x.key === "realistic");
  const simple = () => fight === "simple" && fightSupported();
  const fightButtons = () => [...document.querySelectorAll("#fightSeg button")].map((b) => /** @type {HTMLButtonElement} */ (b));
  function showFight() {
    $("fightPair").hidden = !fightSupported();
    for (const b of fightButtons()) b.setAttribute("aria-checked", String(b.dataset.fight === fight));
  }

  // ---------- data ----------
  // Everything below runs once the engine's list is in (loadMeta).
  const M = () => /** @type {SimMeta} */ (meta);
  /** @param {string} id */
  const champ = (id) => M().champions.find((c) => c.id.toLowerCase() === String(id).toLowerCase());
  /** @param {string} k */
  const itemName = (k) => (M().items.find((i) => i.key === k) || { name: k }).name;
  /** @param {string} k */
  const augName = (k) => (M().augments.find((a) => a.key === k) || { name: k }).name;
  /** @param {string} id */
  function buildOf(id) {
    const p = popular.get(String(id).toLowerCase());
    return { items: p ? p.items.slice() : [], augs: p ? p.augments.slice() : [] };
  }
  /** @param {string} id @returns {SimTeamSlot} */
  function slotFor(id) { const b = buildOf(id); return { id, items: b.items, augs: b.augs, custom: false }; }
  /** @param {SimMetaChampion} a @param {SimMetaChampion} b */
  const pairShare = (a, b) => {
    const x = Number(a.key), y = Number(b.key);
    return together.get(Math.min(x, y) + "|" + Math.max(x, y)) || 0;
  };
  // Grows a team to n champions the way real lineups look: starting from the given ones (else the pair
  // seen together most often), it adds whoever plays most often alongside those already in. Champions
  // in `taken` are left out; without pair data it falls back to the most picked champions.
  /** @param {number} n @param {string[]} start @param {Set<string>} taken */
  function popularTeam(n, start, taken) {
    const team = start.map((id) => champ(id)).filter((c) => !!c).slice(0, n);
    const free = () => M().champions.filter((c) => !taken.has(c.id.toLowerCase()) && !team.includes(c));
    const pick = M().enemies.slice().sort((a, b) => b.weight - a.weight);
    if (!team.length && together.size) {
      /** @type {SimMetaChampion[] | null} */
      let best = null;
      let top = 0;
      for (const a of free()) for (const b of free()) if (a.key < b.key && pairShare(a, b) > top) { top = pairShare(a, b); best = [a, b]; }
      if (best) team.push(...best.slice(0, n));
    }
    while (team.length < n) {
      /** @type {SimMetaChampion | null | undefined} */
      let best = null;
      let top = 0;
      for (const c of free()) {
        const w = team.reduce((sum, t) => sum + pairShare(c, t), 0);
        if (w > top) { top = w; best = c; }
      }
      if (!best) best = pick.map((e) => champ(e.id)).find((c) => c && free().includes(c)) || free()[0];
      if (!best) break;
      team.push(best);
    }
    return team.map((c) => slotFor(c.id));
  }
  /** @param {SimTeamSlot[]} list */
  const ids = (list) => new Set(list.map((s) => s.id.toLowerCase()));
  // Both teams as the most commonly seen lineups; the champion named in the link joins yours. A link with
  // ?allies=Jinx,Lux,... (the Tier List's Full teams, "Simulate this team") sets your whole team instead, the first
  // time only: Most popular teams afterwards means the popular lineups again.
  let linked = (new URLSearchParams(location.search).get("allies") || "").split(",").filter(Boolean);
  function popularTeams() {
    const want = new URLSearchParams(location.search).get("champ");
    const you = want ? champ(want) : undefined;
    // Each champion fights once: a link naming one twice (allies=Jinx,Jinx,Lux) keeps the first.
    const given = linked.filter((id, i) => champ(id) && linked.findIndex((x) => x.toLowerCase() === id.toLowerCase()) === i);
    linked = [];
    teams.allies = popularTeam(sizes.allies, given.length ? given : you ? [you.id] : [], new Set());
    teams.foes = popularTeam(sizes.foes, [], ids(teams.allies));
  }
  // A side of random champions, none of them on the other team.
  /** @param {Side} side */
  function randomTeam(side) {
    const other = ids(teams[side === "allies" ? "foes" : "allies"]);
    const pool = M().champions.filter((c) => !other.has(c.id.toLowerCase()));
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    teams[side] = pool.slice(0, sizes[side]).map((c) => slotFor(c.id));
  }
  // A new team size: drop champions from the end, or add whoever plays most often with the rest.
  /** @param {Side} side @param {number} n */
  function resize(side, n) {
    sizes[side] = n;
    const other = side === "allies" ? "foes" : "allies";
    if (teams[side].length > n) teams[side] = teams[side].slice(0, n);
    else {
      const add = popularTeam(n, teams[side].map((s) => s.id), ids(teams[other]));
      teams[side] = teams[side].concat(add.slice(teams[side].length));
    }
  }

  function loadMeta() {
    setBusy(true);
    return call(["--list", "--json", ...patchArgs()]).then((r) => {
      setBusy(false);
      if (!r.ok) { status(T("The simulator couldn't load its data:") + " " + r.stderr, "err"); return false; }
      const m = /** @type {SimMeta} */ (JSON.parse(r.stdout));
      meta = m;
      showFight();
      // Official names in the page's language (the English one kept for type-to-pick).
      for (const i of m.items) { i.en = i.en || i.name; i.name = NAME("items", i.id, i.name); }
      for (const a of m.augments) { a.en = a.en || a.name; a.name = NAME("augments", a.id, a.name); }
      for (const c of m.champions) { c.en = c.en || c.name; c.name = NAME("champions", c.id, c.name); }
      m.champions.sort((a, b) => a.name.localeCompare(b.name));
      popular.clear();
      for (const e of m.enemies) popular.set(e.id.toLowerCase(), { items: e.items, augments: e.augments });
      if (!teams.allies.length) popularTeams();
      else {
        // A new patch: keep the champions, refresh builds nobody changed.
        for (const side of /** @type {const} */ (["allies", "foes"]))
          teams[side] = teams[side].filter((s) => champ(s.id)).map((s) => (s.custom ? s : slotFor(s.id)));
      }
      render();
      return true;
    });
  }

  // ---------- type-to-pick ----------
  // A champion slot is a text box (Nico 2026-12-23; the change-build panel's items and augments too, below): type a name, in the page's language or English, or a nickname
  // ("mf", "kaisa", "j4"; champion-nicknames.json beside this page, a copy of the site's
  // web/src/data/champion-nicknames.json kept equal by a unit test, so the page has it when served on its own too) and pick
  // from the matches; arrows and Enter, or a tap. An exact name or nickname comes first, then names that start with the
  // text, then names that contain it. Leaving the box keeps an exact match, else the champion it had.
  // Folding like the site's search (web/src/lib/fold.ts foldName): case, accents, spaces and punctuation ignored.
  const fold = (/** @type {string} */ s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\s'\u2019.&:!,_-]/g, "");
  /** @type {Record<string, string[]>} */
  let nicknames = {};
  fetch("champion-nicknames.json?v=" + (window.REPLAY_VERSION || "0"))
    .then((r) => (r.ok ? r.json() : {}))
    .then((/** @type {Record<string, string[]>} */ d) => { nicknames = d || {}; })
    .catch(() => {});
  /** How well a champion matches folded text: 0 exact name or nickname, 1 a name starts with it, 2 contains it, 3 no.
   *  @param {SimMetaChampion} c @param {string} want */
  function rank(c, want) {
    const w = [c.name, c.en || c.name, c.id].map(fold);
    const nick = Object.entries(nicknames).find(([k]) => k.toLowerCase() === c.id.toLowerCase());
    if (w.includes(want) || (nick && nick[1].map(fold).includes(want))) return 0;
    if (w.some((x) => x.startsWith(want))) return 1;
    return w.some((x) => x.includes(want)) ? 2 : 3;
  }
  let pickerId = 0;
  /** @typedef {{ id: string, name: string, img?: () => HTMLElement }} PickOption */
  /**
   * @typedef {object} PickerSetup
   * @property {() => PickOption[]} list the options, read when the list opens
   * @property {string} value the picked option's id ("" for none)
   * @property {string} label
   * @property {string} placeholder
   * @property {string} className
   * @property {(o: PickOption, want: string) => number} rank 0 exact, 1 starts with it, 2 contains it, 3 no match (want
   *   is folded)
   * @property {(q: string) => string} none the line shown when nothing matches
   * @property {string} [empty] an option that empties the slot, offered first while nothing is typed
   * @property {(id: string, quiet: boolean) => void} onPick quiet: picked on leaving the box
   */
  /** A type-to-pick box (role=combobox) and its list of matches: the champion slots, and the items and augments of the
   *  change-build panel (Nico 2026-12-23, its ten dropdowns). @param {PickerSetup} o */
  function typePicker(o) {
    const wrap = document.createElement("div");
    wrap.className = o.className;
    const input = document.createElement("input");
    const box = document.createElement("ul");
    const id = "pick-list-" + ++pickerId;
    const nameOf = (/** @type {string} */ v) => (v ? (o.list().find((x) => x.id.toLowerCase() === v.toLowerCase()) || { name: v }).name : "");
    let value = o.value;
    let shownName = nameOf(value);
    input.type = "text";
    input.value = shownName;
    // The whole name on hover: a narrow box (the change-build panel on phones) cuts long ones.
    input.title = shownName;
    input.dataset.id = value;
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-label", o.label);
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false");
    input.setAttribute("aria-controls", id);
    input.setAttribute("placeholder", o.placeholder);
    input.autocomplete = "off";
    input.spellcheck = false;
    box.id = id;
    box.setAttribute("role", "listbox");
    box.setAttribute("aria-label", o.label);
    box.hidden = true;
    /** @type {PickOption[]} */
    let shown = [];
    let active = -1;
    const setActive = (/** @type {number} */ n) => {
      active = n;
      [...box.children].forEach((li, k) => li.setAttribute("aria-selected", String(k === n)));
      const li = box.children[n];
      if (li) { input.setAttribute("aria-activedescendant", li.id); li.scrollIntoView({ block: "nearest" }); }
      else input.removeAttribute("aria-activedescendant");
    };
    /** The options matching what was typed, best first (in list order within each kind). @param {string} q */
    const matches = (q) => {
      const want = fold(q);
      const all = o.list();
      if (!want) return o.empty && value ? [{ id: "", name: o.empty }, ...all] : all;
      return all.map((x) => ({ x, r: o.rank(x, want) })).filter((m) => m.r < 3).sort((a, b) => a.r - b.r).map((m) => m.x);
    };
    const open = (/** @type {string} */ q) => {
      shown = matches(q);
      box.textContent = "";
      shown.forEach((c, k) => {
        const li = document.createElement("li");
        li.id = id + "-" + k;
        li.setAttribute("role", "option");
        li.dataset.id = c.id;
        if (!c.id) li.className = "clear";
        if (c.img) li.append(c.img());
        li.append(c.name);
        // pointerdown keeps the focus in the box, so the tap picks instead of closing the list first.
        li.addEventListener("pointerdown", (e) => e.preventDefault());
        li.addEventListener("click", () => choose(c.id));
        box.append(li);
      });
      if (!shown.length) {
        const li = document.createElement("li");
        li.className = "none";
        li.textContent = o.none(q);
        box.append(li);
      }
      box.hidden = false;
      input.setAttribute("aria-expanded", "true");
      setActive(q && shown.length ? 0 : -1);
    };
    // Closing forgets the matches, so a later Enter can't pick a dismissed one.
    const close = () => { box.hidden = true; shown = []; active = -1; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); };
    const choose = (/** @type {string} */ pid, quiet = false) => {
      close();
      if (pid.toLowerCase() === value.toLowerCase()) { input.value = shownName; return; }
      value = pid;
      shownName = nameOf(pid);
      input.value = shownName;
      input.title = shownName;
      input.dataset.id = pid;
      o.onPick(pid, quiet);
    };
    input.addEventListener("focus", () => { input.select(); open(""); });
    // A click on the box it already has the focus of (after Escape, or a pick) opens the list again.
    input.addEventListener("click", () => { if (box.hidden) open(""); });
    input.addEventListener("input", () => open(input.value));
    input.addEventListener("keydown", (e) => {
      // Enter and the arrows belong to the input method (IME) while it is still composing a name.
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (box.hidden) open(input.value === shownName ? "" : input.value);
        const n = shown.length;
        if (n) setActive(e.key === "ArrowDown" ? (active < 0 ? 0 : (active + 1) % n) : active <= 0 ? n - 1 : active - 1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        const c = box.hidden ? undefined : shown[active] || (input.value !== shownName ? shown[0] : undefined);
        if (c) choose(c.id); else { close(); input.value = shownName; }
      } else if (e.key === "Escape") {
        if (!box.hidden) e.stopPropagation();
        close();
        input.value = shownName;
        input.select();
      }
    });
    input.addEventListener("blur", () => {
      if (box.hidden) return;
      // An exact name typed counts as picked; anything else puts the old pick back.
      const want = fold(input.value);
      const exact = input.value !== shownName && want ? o.list().find((x) => o.rank(x, want) === 0) : undefined;
      if (exact) choose(exact.id, true); else { close(); input.value = shownName; }
    });
    wrap.append(input, box);
    return wrap;
  }
  /** A champion slot's box. @param {() => SimMetaChampion[]} list the champions that can be picked, read when the list
   *  opens @param {string} value @param {string} label @param {(id: string, quiet?: boolean) => void} onPick */
  function champPicker(list, value, label, onPick) {
    const current = champ(value);
    /** @param {SimMetaChampion} c @returns {PickOption} */
    const opt = (c) => ({ id: c.id, name: c.name, img: () => icon(c.id) });
    const byId = new Map(M().champions.map((c) => [c.id.toLowerCase(), c]));
    return typePicker({
      list: () => list().map(opt),
      value: current ? current.id : value,
      label,
      placeholder: T("Type a champion"),
      className: "champ-pick",
      rank: (x, want) => { const c = byId.get(x.id.toLowerCase()); return c ? rank(c, want) : 3; },
      // A champion named exactly who plays in another slot: say so (each champion fights once).
      none: (q) => {
        const want = fold(q);
        const there = want ? M().champions.find((c) => rank(c, want) === 0) : undefined;
        return there ? T("{name} is already in this fight", { name: there.name }) : T("No champion matches");
      },
      onPick: (id, quiet) => onPick(id, quiet),
    });
  }
  // Items in the change-build panel match by name (the page's language or English) and by the site's item search words
  // ("bf", "dcap"; item-keywords.json beside this page, a copy of web/src/data/item-keywords.json kept equal by a unit
  // test); augments by name.
  // On the site the page's language adds its own words (/i18n/item-keywords/<code>.json, like the site's search).
  /** @type {Record<string, string>[]} */
  const itemWords = [];
  /** @param {string} url */
  const loadWords = (url) => fetch(url)
    .then((r) => (r.ok ? r.json() : {}))
    .then((/** @type {Record<string, string>} */ d) => { if (d) itemWords.push(d); })
    .catch(() => {});
  loadWords("item-keywords.json?v=" + (window.REPLAY_VERSION || "0"));
  if (window.I18N.lang !== "en") loadWords("/i18n/item-keywords/" + window.I18N.lang + ".json");
  /** An item's search words in every loaded list; Mayhem copies (223031) share the base item's (3031).
   *  @param {number} id */
  const wordsOf = (id) => {
    const k = String(id >= 220000 && id < 230000 ? id - 220000 : id);
    return itemWords.flatMap((d) => String(d[k] || "").split(";"));
  };
  /** @param {string[]} names @param {string[]} words @param {string} want */
  function rankText(names, words, want) {
    const n = names.map(fold), w = words.map(fold).filter(Boolean);
    if (n.includes(want) || w.includes(want)) return 0;
    if (n.some((x) => x.startsWith(want))) return 1;
    return n.some((x) => x.includes(want)) || w.some((x) => x.startsWith(want)) ? 2 : 3;
  }
  /** @param {string} id */
  function icon(id) {
    const c = champ(id), im = document.createElement("img");
    im.alt = "";
    im.loading = "lazy";
    if (c && c.key) im.src = ICON + c.key + ".png";
    im.onerror = () => { im.removeAttribute("src"); };
    return im;
  }
  function render() {
    for (const side of /** @type {const} */ (["allies", "foes"])) {
      const box = $(side);
      box.textContent = "";
      teams[side].forEach((slot, i) => box.append(slotRow(side, i, slot)));
      const sz = $(side === "allies" ? "allySize" : "foeSize");
      if (sz) sz.value = String(sizes[side]);
    }
  }
  // "Your build · change" or "Most popular build · change" on a champion's build toggle.
  /** @param {HTMLElement} sum @param {boolean} custom */
  function summaryText(sum, custom) {
    sum.textContent = "";
    if (custom) { const b = document.createElement("b"); b.textContent = T("Your build"); sum.append(b); }
    else sum.append(T("Most popular build"));
    sum.append(" · " + T("change"));
  }
  /** @param {Side} side @param {number} i @param {SimTeamSlot} slot */
  function slotRow(side, i, slot) {
    const row = document.createElement("div");
    row.className = "slot";
    const pick = document.createElement("div");
    pick.className = "pick";
    // Who's free is read when the list opens: a pick made in another slot on leaving it (no re-render) counts too.
    const opts = () => {
      const now = new Set([...teams.allies, ...teams.foes].filter((s) => s !== slot).map((s) => s.id.toLowerCase()));
      return M().champions.filter((c) => !now.has(c.id.toLowerCase()));
    };
    const label = side === "allies" ? (i ? T("Ally {n}", { n: i }) : T("Your champion")) : T("Enemy {n}", { n: i + 1 });
    pick.append(champPicker(opts, slot.id, label, (id, quiet) => {
      teams[side][i] = slotFor(id);
      // Picked on leaving the box: only this row is redrawn, so the click or Tab that left it still lands.
      if (quiet) row.replaceWith(slotRow(side, i, teams[side][i]));
      else render();
    }));
    if (side === "allies" && i === 0) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = T("You");
      pick.append(tag);
    }
    const det = document.createElement("details");
    const sum = document.createElement("summary");
    summaryText(sum, slot.custom);
    det.append(sum);
    det.addEventListener("toggle", () => { if (det.open && !det.querySelector(".gear")) det.append(gear(side, i, slot, sum)); });
    row.append(icon(slot.id), pick, det);
    return row;
  }
  /** @param {Side} side @param {number} i @param {SimTeamSlot} slot @param {HTMLElement} sum */
  function gear(side, i, slot, sum) {
    const box = document.createElement("div");
    box.className = "gear";
    const byKey = new Map(M().items.map((x) => [x.key, x]));
    /** @type {PickOption[]} */
    const items = M().items.slice().sort((a, b) => a.name.localeCompare(b.name)).map((x) => ({ id: x.key, name: x.name }));
    const c = champ(slot.id), pool = new Set((c && c.augments) || []);
    for (const k of slot.augs) pool.add(k);
    const augByKey = new Map(M().augments.map((x) => [x.key, x]));
    /** @type {PickOption[]} */
    const augs = M().augments.filter((a) => pool.has(a.key))
      .map((a) => ({ id: a.key, name: a.modeled === false ? a.name + " " + T("(no effect yet)") : a.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    // Each box's pick, in order; the slot keeps the filled ones.
    const itemPicks = slot.items.slice(), augPicks = slot.augs.slice();
    const changed = () => {
      slot.items = itemPicks.filter(Boolean);
      slot.augs = augPicks.filter(Boolean);
      slot.custom = true;
      summaryText(sum, true);
    };
    /** @param {PickOption[]} list @param {string[]} picks @param {number} k @param {string} label @param {string} placeholder
     *  @param {(o: PickOption, want: string) => number} rankOf @param {string} none */
    const box1 = (list, picks, k, label, placeholder, rankOf, none) =>
      typePicker({
        list: () => list,
        value: picks[k] || "",
        label,
        placeholder,
        className: "type-pick",
        rank: rankOf,
        none: () => none,
        empty: T("(empty)"),
        onPick: (id) => { picks[k] = id; changed(); },
      });
    const head = (/** @type {string} */ t) => { const s = document.createElement("span"); s.textContent = t; box.append(s); };
    head(T("Items"));
    /** @param {PickOption} o @param {string} want */
    const itemRank = (o, want) => {
      const x = byKey.get(o.id);
      return rankText([o.name, (x && x.en) || o.name], x ? wordsOf(x.id) : [], want);
    };
    for (let k = 0; k < Math.max(6, slot.items.length); k++)
      box.append(box1(items, itemPicks, k, T("Item {n}", { n: k + 1 }), T("Type an item"), itemRank, T("No item matches")));
    head(T("Augments"));
    /** @param {PickOption} o @param {string} want */
    const augRank = (o, want) => {
      const x = augByKey.get(o.id);
      return rankText([x ? x.name : o.name, (x && x.en) || o.name], [], want);
    };
    for (let k = 0; k < 4; k++)
      box.append(box1(augs, augPicks, k, T("Augment {n}", { n: k + 1 }), T("Type an augment"), augRank, T("No augment matches")));
    const reset = document.createElement("button");
    reset.type = "button";
    reset.textContent = T("Most popular build");
    reset.style.gridColumn = "1 / -1";
    reset.addEventListener("click", () => { teams[side][i] = slotFor(slot.id); render(); });
    box.append(reset);
    return box;
  }

  // ---------- running ----------
  /** @param {SimTeamSlot} slot */
  function entry(slot) {
    if (!slot.custom) return slot.id;
    let s = slot.id;
    if (slot.items.length) s += ":items=" + slot.items.join("+");
    if (slot.augs.length) s += ":augs=" + slot.augs.join("+");
    return s;
  }
  // The last fight's trace (JSON text), for a replay frame that loads after it.
  /** @type {string | null} */
  let lastTrace = null;
  // A message to the site page's other frames (the replay), when this page is embedded on the same origin.
  /** @param {unknown} msg */
  function toSiblings(msg) {
    if (window.parent === window) return;
    try {
      const frames = window.parent.frames;
      for (let i = 0; i < frames.length; i++) if (frames[i] !== window) frames[i].postMessage(msg, location.origin);
    } catch (e) { /* not same-origin */ }
  }
  window.addEventListener("message", (e) => {
    if (e.origin !== location.origin || !e.data || e.data.type !== "deeparam-team-ready" || !lastTrace || !e.source) return;
    /** @type {Window} */ (e.source).postMessage({ type: "deeparam-team-trace", trace: lastTrace, user: false }, location.origin);
  });
  /** @param {boolean} on */
  function setBusy(on) {
    busy = on;
    toSiblings({ type: "deeparam-team-busy", on });
    for (const b of /** @type {const} */ (["runTeam", "popularTeams", "randomBoth", "randomAllies", "randomFoes", "allySize", "foeSize", "patchSel", "aceSel"])) if ($(b)) $(b).disabled = on;
    for (const b of fightButtons()) b.disabled = on;
  }
  // user: the visitor asked for this fight (the site scrolls the replay into view); the first one runs on its own.
  function run(user = true) {
    if (busy || !meta) return;
    const [you, ...allies] = teams.allies;
    // The true 5v5 (2026-12-06): every champion's kit acts in one fight; --trace keeps a typical one for the replay.
    const args = ["--champ", you.id, "--allies", allies.map(entry).join(","), "--team", teams.foes.map(entry).join(","),
      "--team5", "--trace", "/trace.json", "--trials", String(TRIALS), "--json", ...patchArgs()];
    const isSimple = simple();
    if (isSimple) args.push("--set", "realistic=0");
    if (you.custom) {
      args.push("--items", you.items.join(","));
      if (you.augs.length) args.push("--augs", you.augs.join(","));
    }
    setBusy(true);
    status(T("Simulating the teamfight…"), "busy");
    call(args, toAce ? { team5_to_ace: toAce } : undefined).then((r) => {
      setBusy(false);
      if (!r.ok) { status(T("The simulation failed:") + " " + (r.stderr || T("unknown error")).replace(/^error:\s*/, ""), "err"); return; }
      /** @type {SimTeamTrace | null} */
      let trace = null;
      try { trace = r.trace ? JSON.parse(r.trace) : null; } catch (e) { trace = null; }
      show(/** @type {SimTeamResult} */ (JSON.parse(r.stdout)), trace);
      if (trace && r.trace) {
        lastTrace = r.trace;
        const msg = { type: "deeparam-team-trace", trace: r.trace, user };
        toSiblings(msg);
        try { if (window.parent !== window) window.parent.postMessage({ type: "deeparam-team-shown", user }, location.origin); } catch (e) { /* not same-origin */ }
      }
      status((patch === "pbe" ? T("Done, on the PBE patch's numbers.") : T("Done. Change anyone and simulate again.")) +
        (isSimple ? " " + T("Perfect-play fight: every hit lands and items are timed perfectly.") : ""));
    });
  }
  const pct = (/** @type {number} */ x) => Math.round(x * 100) + "%";
  /** @param {SimTeamResult} res @param {SimTeamTrace | null} trace */
  function show(res, trace) {
    $("result").hidden = false;
    const w = $("winRate");
    w.textContent = pct(res.win_rate);
    w.className = res.win_rate >= 0.55 ? "good" : res.win_rate <= 0.45 ? "bad" : "";
    // When embedded in the site (same origin), let it buzz and chime when your team is favoured.
    if (res.win_rate > 0.5 && window.parent !== window) {
      try { window.parent.postMessage({ type: "deeparam-haptic", kind: "win" }, location.origin); } catch {}
    }
    $("trials").textContent = (res.trials || TRIALS).toLocaleString();
    $("fightLen").textContent = T("{n} s", { n: res.fight_length.toFixed(1) });
    $("teamDps").textContent = Math.round(res.team_dps).toLocaleString();
    $("enemyDps").textContent = Math.round(res.enemy_dps).toLocaleString();
    // The fight shown (the replay's): who won, how long it took and each team's Health left.
    $("shownStats").hidden = !trace;
    $("shownWinner").hidden = !trace;
    if (trace) {
      const f = trace.fight, win = $("shownWinner");
      win.textContent = f.winner === "ally" ? T("Your team wins") : f.winner === "enemy" ? T("Enemy team wins") : T("Draw");
      win.className = f.winner === "ally" ? "good" : f.winner === "enemy" ? "bad" : "";
      // Each team's Health left: the sum of its units' own (absolute) Health left, and that share of the team's Health.
      const hpLeft = (/** @type {"ally" | "enemy"} */ side) => {
        let left = 0, max = 0;
        for (const x of trace.units) if (x.side === side) { left += Math.max(0, x.totals ? x.totals.hp_left : 0); max += x.max_hp || 0; }
        return Math.round(left).toLocaleString() + " (" + pct(max > 0 ? left / max : 0) + ")";
      };
      $("allyHpLeft").textContent = hpLeft("ally");
      $("foeHpLeft").textContent = hpLeft("enemy");
    }
    const sideOf = (/** @type {"ally" | "enemy"} */ side) => (trace ? trace.units.filter((x) => x.side === side) : []);
    table($("allyTable"), T("Your team"), res.members, sideOf("ally"));
    table($("foeTable"), T("Enemy team"), res.enemies, sideOf("enemy"));
    alignTables();
    // Who goes down when: in the fight shown, else in a median-length fight.
    /** @type {{t: number, side: "ally" | "enemy", champion: string}[]} */
    const timeline = trace
      ? trace.fight.deaths.map((d) => { const x = trace.units.find((y) => y.uid === d.u); return { t: d.t, side: x ? x.side : d.u < 5 ? "ally" : "enemy", champion: x ? x.champion : "" }; })
      : res.timeline;
    const fightEnd = trace ? trace.fight.duration : res.fight_length;
    const track = $("track"), end = Math.max(fightEnd, ...timeline.map((e) => e.t), 1);
    track.querySelectorAll(".tick").forEach((n) => n.remove());
    // Champions going down close together are spread apart so every portrait shows.
    const gap = (36 / Math.max(200, track.clientWidth)) * 100;
    for (const side of /** @type {const} */ (["ally", "enemy"])) {
      const evs = timeline.filter((e) => e.side === side);
      /** @type {number[]} */
      const xs = [];
      for (const e of evs) xs.push(Math.max(3, (e.t / end) * 100, xs.length ? xs[xs.length - 1] + gap : 0));
      // Too many to fit: slide them back left, keeping the gaps.
      for (let i = xs.length - 1; i >= 0; i--) xs[i] = Math.min(xs[i], 97 - (xs.length - 1 - i) * gap);
      evs.forEach((e, i) => {
        const t = document.createElement("div");
        t.className = "tick " + e.side;
        t.style.left = Math.max(0, xs[i]) + "%";
        const c = champ(e.champion);
        t.title = T("{name} goes down at {t} s", { name: c ? c.name : e.champion, t: e.t.toFixed(1) });
        const lbl = document.createElement("span");
        lbl.textContent = e.t.toFixed(1) + "s";
        t.append(icon(e.champion), lbl);
        track.append(t);
      });
    }
    $("axisEnd").textContent = T("{n} s", { n: end.toFixed(1) });
  }
  // One team's table: each champion's totals in the fight shown (damage, taken, mitigated, healing and shields on
  // itself and teammates, crowd control dealt, kills / deaths / assists, Health left) and how often it survives
  // over every fight simulated. Without a traced fight, the older columns (DPS, share, time standing).
  /** @param {HTMLTableElement} el @param {string} title @param {SimTeamMember[]} list @param {SimTeamTraceUnit[]} units */
  function table(el, title, list, units) {
    el.textContent = "";
    const head = el.insertRow();
    const heads = units.length
      ? [title, T("Damage"), T("Damage taken"), T("Damage mitigated"), T("Healing done"), T("Shielding"), T("Crowd control"), T("K / D / A"), T("Health left"), T("Survives")]
      : [title, "DPS", T("Share"), T("Standing"), T("Survives")];
    for (const h of heads) {
      const th = document.createElement("th");
      th.textContent = h;
      head.append(th);
    }
    const num = (/** @type {number} */ x) => Math.round(x).toLocaleString();
    list.forEach((m, i) => {
      const tr = el.insertRow();
      const who = tr.insertCell();
      who.className = "who";
      const nm = document.createElement("span");
      nm.textContent = NAME("champions", m.champion, m.name);
      who.title = m.build.items.map((k) => itemName(k)).concat(m.build.augments.map((a) => augName(a))).join(", ");
      // The icon and name sit in a box of their own: a flex cell stops being a table cell, and its row line stopped
      // at the name.
      const inner = document.createElement("span");
      inner.className = "who-in";
      inner.append(icon(m.champion), nm);
      who.append(inner);
      const cell = (/** @type {string} */ text) => { tr.insertCell().textContent = text; };
      const x = units[i], tt = x && x.totals;
      if (tt) {
        cell(num(tt.dmg)); cell(num(tt.taken)); cell(num(tt.mitigated));
        cell(num(tt.healed + tt.healed_allies)); cell(num(tt.shielded + tt.shielded_allies));
        cell(T("{n} s", { n: tt.cc.toFixed(1) }));
        cell(tt.kills + " / " + tt.deaths + " / " + tt.assists);
        cell(pct(x.max_hp > 0 ? Math.max(0, tt.hp_left) / x.max_hp : 0));
        cell(pct(m.survival));
        return;
      }
      cell(Math.round(m.summary.mean_dps).toLocaleString());
      const share = tr.insertCell();
      share.textContent = pct(m.share);
      const bar = document.createElement("span");
      bar.className = "share";
      bar.innerHTML = "<i></i>";
      /** @type {HTMLElement} */ (bar.firstChild).style.width = Math.round(m.share * 100) + "%";
      share.append(bar);
      cell(T("{n} s", { n: m.time_alive.toFixed(1) }));
      cell(pct(m.survival));
    });
  }

  // The two teams' tables line up column by column (2026-12-23 sweep: each table sized its own columns to its own names
  // and numbers, so Your team's and Enemy team's columns sat apart): every column is as wide as its widest cell in
  // either table. The tables are measured at their natural width, then both get the same column widths.
  function alignTables() {
    const tables = [$("allyTable"), $("foeTable")];
    /** @type {number[]} */
    const widest = [];
    for (const t of tables) {
      const head = t.rows[0];
      if (head) for (const th of Array.from(head.cells)) th.style.width = "";
      const was = t.style.width;
      t.style.width = "auto";
      t.style.minWidth = "";
      for (const row of Array.from(t.rows)) Array.from(row.cells).forEach((c, i) => { widest[i] = Math.max(widest[i] || 0, c.getBoundingClientRect().width); });
      t.style.width = was;
    }
    if (!widest.some((w) => w > 0)) return; // not on screen yet
    const sum = widest.reduce((a, w) => a + Math.ceil(w), 0);
    for (const t of tables) {
      // On a phone the tables are wider than their box and scroll: the least width keeps every column its width.
      t.style.minWidth = sum + "px";
      if (t.rows[0]) Array.from(t.rows[0].cells).forEach((th, i) => { th.style.width = Math.ceil(widest[i] || 0) + "px"; });
    }
  }
  // Late web fonts and the site's frame look change the text's width: measure again.
  const shown = () => $("allyTable").rows.length > 0;
  if (document.fonts) document.fonts.ready.then(() => { if (shown()) alignTables(); });
  addEventListener("resize", () => { if (shown()) alignTables(); });

  // ---------- wiring ----------
  $("runTeam").addEventListener("click", () => run());
  // Both lineup buttons fight at once: the replay shows the new fight.
  $("popularTeams").addEventListener("click", () => { if (meta) { popularTeams(); render(); run(); } });
  $("randomAllies").addEventListener("click", () => { if (meta) { randomTeam("allies"); render(); } });
  $("randomFoes").addEventListener("click", () => { if (meta) { randomTeam("foes"); render(); } });
  // Random (2026-12-05, the Simulator's Fight tab): both lineups at once, at the size the preset set.
  $("randomBoth").addEventListener("click", () => { if (meta) { randomTeam("allies"); randomTeam("foes"); render(); run(); } });
  // The site's Fight tab has its own Random at the top (components/SimFight.tsx, 2026-12-07): it does the same here.
  window.addEventListener("message", (e) => {
    if (e.origin === location.origin && e.data && e.data.type === "deeparam-sim-random") $("randomBoth").click();
  });
  // The gear menu (Patch, Fight, Most popular teams, How it works) closes on a click outside it, on Escape and once
  // Most popular teams starts a fight.
  const setMenu = /** @type {HTMLDetailsElement} */ (document.getElementById("setMenu"));
  document.addEventListener("click", (e) => { if (setMenu.open && !setMenu.contains(/** @type {Node} */ (e.target))) setMenu.open = false; });
  setMenu.addEventListener("keydown", (e) => { if (e.key === "Escape" && setMenu.open) { setMenu.open = false; setMenu.querySelector("summary")?.focus(); } });
  $("popularTeams").addEventListener("click", () => { setMenu.open = false; });
  for (const [id, side] of /** @type {const} */ ([["allySize", "allies"], ["foeSize", "foes"]])) {
    const sel = $(id);
    if (!sel) continue;
    if (FIXED) { /** @type {HTMLLabelElement} */ (sel.closest("label")).hidden = true; continue; }
    sel.addEventListener("change", () => { if (meta) { resize(side, Number(sel.value)); render(); } });
  }
  if (FIXED) {
    document.title = document.title.replace(/Teamfight/, FIXED + "v" + FIXED);
    $("pageTitle").textContent = FIXED + "v" + FIXED;
  }
  const aceSel = $("aceSel");
  aceSel.value = String(toAce);
  $("acePair").hidden = false;
  aceSel.addEventListener("change", () => {
    toAce = Number(aceSel.value) || 0;
    try { localStorage.setItem(ACE_KEY, String(toAce)); } catch (e) { /* the pick lasts until the page closes */ }
    if (meta && !$("result").hidden) run();  // a fight on screen is fought again the new way
  });
  $("patchSel").addEventListener("change", (e) => {
    patch = $("patchSel").value;
    loadMeta().then((ok) => {
      if (!ok) return;
      status(patch === "pbe" ? T("PBE patch: the fight now uses the test server's numbers.") : T("Live patch again."));
      if (!$("result").hidden) run();  // a fight on screen is fought again on the other patch
    });
  });
  for (const b of fightButtons())
    b.addEventListener("click", () => {
      if (busy || b.dataset.fight === fight) return;
      fight = /** @type {string} */ (b.dataset.fight);
      try { localStorage.setItem(FIGHT_KEY, fight); } catch (e) { /* the pick lasts until the page closes */ }
      showFight();
      if (meta && !$("result").hidden) run();  // a fight on screen is fought again the new way
    });
  try {
    worker = new Worker("sim-worker.js?v=" + (window.REPLAY_VERSION || "0"));
    worker.onmessage = (/** @type {MessageEvent<SimWorkerResult>} */ e) => { const r = pending.get(e.data.id); pending.delete(e.data.id); if (r) r(e.data); };
    worker.onerror = () => status(T("The simulator couldn't start in this browser."), "err");
    // The most popular lineups fight once on their own, so the replay has a fight to show from the start.
    Promise.all([window.I18N.ready, pairsReady]).then(loadMeta).then((ok) => { if (ok) run(false); });
  } catch (e) {
    status(T("The simulator needs Web Workers, which this browser blocks."), "err");
  }
})();
