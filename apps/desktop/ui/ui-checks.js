// Screen checks for the companion (and any page): catch small UI problems without Nico pointing them out
// (Nico 2026-12-03: "How can you better detect smaller issues like ui not making sense in one area").
//
// Two readers, both on what is on screen only (visible elements, their text and icons; hover titles are ignored,
// because a player in a game has seconds per alt-tab and never hovers):
//   DeepUiChecks.check(doc)        rules that fail when parts of the screen disagree or show junk
//   DeepUiChecks.readAsPlayer(doc) a pretend player: reads the screen, decides what to do, says what confused it
// DeepUiChecks.compare(read, shown) then checks the player's decision against what the app meant (the owner app's
// shown.jsonl line: {kind: "augs", offer, take, reroll} or {kind: "items", next, path}).
//   DeepUiChecks.shop(game, recipes) what the screen says to buy and sell, against your gold and six slots
//
// Never loaded by the app itself: only by the page tests (web/tests/e2e/companion-ui.spec.ts) and the after-game
// screen review (apps/desktop/tools/ui-review.mjs), both of which run outside a game. Plain script, no build step.
(function () {
  // Levels: "error" fails the tests (the screen contradicts itself or shows junk); "warn" is likely a problem; "flag" is
  // only possibly one (Nico 2026-12-03: "detecting possible flags even if it's false positive ... user experience,
  // readability"). warn and flag never fail a test: they go on the list Nico reviews, worst first.
  /** @typedef {{ rule: string, level: "error" | "warn" | "flag", text: string, where?: string }} UiFinding */

  /** @param {Element} el */
  const visible = (el) => {
    const h = /** @type {HTMLElement} */ (el);
    if (!h.getClientRects || !h.getClientRects().length) return false;
    const st = getComputedStyle(h);
    if (st.visibility === "hidden" || st.display === "none" || Number(st.opacity) === 0) return false;
    // inside a closed <details> (only its summary shows)
    const d = h.closest("details:not([open])");
    if (d && !h.closest("summary") && d !== h) return false;
    return true;
  };
  /** @param {Element | null | undefined} el */
  const text = (el) => (el ? (/** @type {HTMLElement} */ (el).innerText ?? el.textContent ?? "").replace(/\s+/g, " ").trim() : "");
  /** @param {Element} el */
  const where = (el) => {
    const parts = [];
    for (let e = /** @type {Element | null} */ (el); e && parts.length < 4 && e !== document.body; e = e.parentElement) {
      parts.unshift(e.tagName.toLowerCase() + (e.id ? `#${e.id}` : "") + (e.classList.length ? "." + [...e.classList].slice(0, 2).join(".") : ""));
    }
    return parts.join(" > ");
  };
  /** @param {Element} el */
  const hasPicture = (el) => [el, ...el.querySelectorAll("*")].some((i) => visible(i) && i.getBoundingClientRect().width >= 8
    && (/^(IMG|SVG|CANVAS|PICTURE|VIDEO)$/i.test(i.tagName) || getComputedStyle(i).backgroundImage !== "none"));

  // Words that mean the page printed a value it didn't have. "#1234" is an augment or item id shown instead of
  // its name (Nico 2026-11-24: not "#3172"); ranks like "#12" stay fine.
  const JUNK = /(^|[^\w.])(NaN|undefined|null|-?Infinity(?=%| ?pts| ?gold|$)|\[object Object\])(?![\w])|(^|\s)#\d{4,}\b|\$\{|\{\{/;
  // Elements a player reads as one card, tile, button or label: empty ones are a hole in the screen.
  const BLOCKS = ".row, .card, .slot, .chip, .badge, .cue, .tag, .box, button, .g, .aug";

  /** @param {Document} doc @returns {UiFinding[]} */
  function check(doc = document) {
    /** @type {UiFinding[]} */
    const out = [];
    const add = (/** @type {UiFinding["rule"]} */ rule, /** @type {UiFinding["level"]} */ level, /** @type {string} */ t, /** @type {Element | undefined} */ el) =>
      out.push({ rule, level, text: t, ...(el ? { where: where(el) } : {}) });

    // 1. Junk values in visible text (leaf-ish elements, so one bad number is reported once).
    for (const el of doc.body.querySelectorAll("*")) {
      if (!visible(el) || el.closest("script, style, template, noscript")) continue;
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ").trim();
      const m = own && JUNK.exec(own);
      // A name split into one element per word (the site's .w spans) leaves "Infinity" of "Infinity Edge" alone in
      // its element: a bare word only counts when the words around it (the parent's text) still read as junk.
      if (m && own === m[0].trim() && el.parentElement && !JUNK.test(text(el.parentElement))) continue;
      if (m) add("junk-text", "error", `Shows "${m[0].trim()}" in "${own.slice(0, 80)}"`, el);
    }

    // 2. Empty blocks: a card, tile, badge or button with no words and no picture.
    for (const el of doc.body.querySelectorAll(BLOCKS)) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 6 || r.height < 6) continue;
      if (!text(el) && !hasPicture(el) && !el.matches("input, select, textarea") && !el.querySelector("input, select, textarea, i, b"))
        add("empty-block", "error", `An empty ${el.className || el.tagName.toLowerCase()} (no words, no picture)`, el);
    }

    // 2b. A labelled box of pictures with none left: "Buy now" and nothing after it (Shaco at respawn, 2026-12-26). A
    // picture that fails every fallback removes itself, so the box's word stood alone.
    for (const el of doc.body.querySelectorAll(".deadshop")) {
      if (!visible(el) || !text(el)) continue;
      if (![...el.children].some((c) => c.tagName === "IMG" && visible(c)))
        add("label-no-item", "error", `"${text(el).slice(0, 40)}" with no item after it`, el);
    }

    // 3. Pictures that didn't load (a hole where an icon should be). Images with a fallback (data-alt/data-drop)
    // have had their chance once the page settled.
    for (const img of doc.body.querySelectorAll("img")) {
      if (!visible(img)) continue;
      const i = /** @type {HTMLImageElement} */ (img);
      if (i.complete && i.naturalWidth === 0 && i.getAttribute("src")) add("broken-image", "warn", `Picture didn't load: ${i.getAttribute("src")}`, img);
    }

    // 4. Text cut off: a label whose words don't fit its box and aren't shown as "…".
    for (const el of doc.body.querySelectorAll(".badge, .cue, .tag, .chip, button, .name, h1, h2, .slot span, .slot .nm, .parts")) {
      if (!visible(el)) continue;
      const h = /** @type {HTMLElement} */ (el), st = getComputedStyle(h);
      if (st.textOverflow === "ellipsis" || st.overflowX === "visible" && st.overflow === "visible") continue;
      // Screen-reader-only labels (1 px boxes, clipped on purpose) aren't seen, so they can't be cut off.
      if (h.clientWidth <= 2 || h.clientHeight <= 2 || /rect\(0/.test(st.clip) || st.clipPath === "inset(50%)") continue;
      if (h.scrollWidth > h.clientWidth + 2 && h.clientWidth > 0) add("text-cut", "warn", `"${text(h).slice(0, 60)}" doesn't fit its box`, el);
    }

    // 5. The same words twice in a row inside one label ("Take Take", "Reroll Reroll").
    for (const el of doc.body.querySelectorAll(".badge, .cue, .tag, .chip, button, h2")) {
      if (!visible(el)) continue;
      // Line by line, so two names on their own lines ("Double Tap" over "Tap Dancer") aren't read as one label;
      // a word said three times running is a name on purpose ("Take'em Down Down Down").
      const lines = (/** @type {HTMLElement} */ (el).innerText ?? el.textContent ?? "").split("\n");
      // and a word followed by a name that starts with it ("Take Take'em Down Down Down now") isn't doubled either
      const m = lines.map((l) => /\b(\w{3,})\s+\1\b(?!['’]\w)/i.exec(l)).find((x) => x && !new RegExp(`\\b${x[1]}\\s+${x[1]}\\s+${x[1]}\\b`, "i").test(x.input));
      if (m) add("doubled-word", "warn", `"${text(el).slice(0, 60)}" repeats "${m[1]}"`, el);
    }

    // 6. The public build (Riot's rules): no numbers on the augment cards and no chance to win or surrender call.
    if (isPublic(doc)) {
      // an augment's own name may hold a digit (Flash 2, 2026-12-23 Malphite replay): only the rest of the card counts
      const unnamed = (/** @type {Element} */ c) => { const n = text(c.querySelector(".name")); return n ? text(c).split(n).join(" ") : text(c); };
      for (const c of doc.querySelectorAll("#augs .card")) if (visible(c) && /\d/.test(unnamed(c))) add("public-number", "error", `Public app shows a number on an augment card: "${text(c).slice(0, 60)}"`, c);
      if (/chance to win|surrender/i.test(text(doc.querySelector("#ff")))) add("public-number", "error", "Public app shows the chance to win or a surrender call in game");
    }

    // 8. Readability (possible issues; false positives are fine here).
    /** @param {string} c @returns {number[] | null} */
    const rgb = (c) => { const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(c); return m ? [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]] : null; };
    /** @param {number[]} c */
    const lum = (c) => { const f = (/** @type {number} */ v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    /** @param {Element} el */
    // null: a picture or gradient sits behind the text, so its contrast can't be read off a colour
    const bgOf = (el) => { for (let e = /** @type {Element | null} */ (el); e; e = e.parentElement) { const st = getComputedStyle(e); if (st.backgroundImage !== "none") return null; const c = rgb(st.backgroundColor); if (c && c[3] > 0.5) return c; } return [9, 11, 15, 1]; };
    const inGame = !!doc.querySelector("#augs");
    const cardNames = [...doc.querySelectorAll("#augs .offer .card .name")].map((e) => (e.textContent ?? "").trim()).filter((n) => n.length > 3).sort((x, y) => y.length - x.length);
    /** @type {Element[]} */
    const leaves = [];
    for (const el of doc.body.querySelectorAll("*")) {
      if (!visible(el) || el.closest("script, style, svg")) continue;
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ").replace(/\s+/g, " ").trim();
      if (!own) continue;
      leaves.push(el);
      const st = getComputedStyle(el), size = parseFloat(st.fontSize), fg = rgb(st.color);
      // 9-10px short labels ("1st", "Taken") are fine (Nico 2026-12-04): flag only below 9px.
      if (size < 9) add("tiny-text", "flag", `Small text (${size}px): "${own.slice(0, 50)}"`, el);
      // gradient text (background-clip: text) paints its own colours: the computed colour says nothing
      const clipText = /text/.test(st.backgroundClip || st.getPropertyValue("-webkit-background-clip")) || rgb(st.getPropertyValue("-webkit-text-fill-color") || "")?.[3] === 0;
      if (fg && !clipText) {
        const bg = bgOf(el), a = lum(fg) * Number(st.opacity || 1), b = bg ? lum(bg) : a, ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        // a button you can't press now is dim on purpose (the "‹" on the first page: 277 of these in a week's games)
        if (bg && !el.closest(":disabled, [aria-disabled=true]") && ratio < (size >= 18 ? 3 : 4.5)) add("low-contrast", "flag", `Hard to read (contrast ${ratio.toFixed(1)}:1): "${own.slice(0, 50)}"`, el);
      }
      // In a game a glance is all there is (Nico 2026-11-24: seconds per alt-tab): long lines don't get read.
      // A card's name counts as one word ("Reroll marked → take The Boom and the Bass" is 5 to read).
      if (inGame && el.closest("#augs .offer, #items")) {
        let t = own; for (const n of cardNames) if (n) t = t.split(n).join("X");
        const words = t.split(/\s+/).filter((w) => /\w/.test(w)).length;
        if (words > 8) add("wordy-in-game", "flag", `${words} words to read in a game: "${own.slice(0, 70)}"`, el);
      }
    }
    // Words drawn on top of other words: each line box of one text against each of another's (a wrapped inline
    // text's bounding box covers whole lines it doesn't paint, so whole boxes would overlap falsely).
    // Only the part that shows counts: a long line cut with "…" keeps its full width in its box, and read as drawn over
    // the label beside it (Vayne's "First for The Boom an…" and "Planned", 2026-12-30).
    /** @typedef {{ left: number, right: number, top: number, bottom: number, width: number, height: number }} Box */
    /** @param {Element} el @returns {Box[]} */
    const shown = (el) => {
      let left = -Infinity, right = Infinity, top = -Infinity, bottom = Infinity, lifted = false;
      for (let e = /** @type {Element | null} */ (el); e && e !== doc.body; e = e.parentElement) {
        const st = getComputedStyle(e);
        // a box placed on its own (absolute) isn't cut by the plain boxes between it and the one it's placed in
        if (lifted && st.position === "static") continue;
        lifted = st.position === "absolute";
        if (st.display === "inline" || st.display === "contents") continue; // overflow doesn't cut these
        const r = e.getBoundingClientRect();
        if (st.overflowX !== "visible") { left = Math.max(left, r.left); right = Math.min(right, r.right); }
        if (st.overflowY !== "visible") { top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom); }
        if (st.position === "fixed") break;
      }
      return [...el.getClientRects()].map((r) => {
        const b = { left: Math.max(r.left, left), right: Math.min(r.right, right), top: Math.max(r.top, top), bottom: Math.min(r.bottom, bottom) };
        return { ...b, width: b.right - b.left, height: b.bottom - b.top };
      }).filter((r) => r.width > 2 && r.height > 2);
    };
    const rects = leaves.slice(0, 400).map((el) => /** @type {[Element, Box[]]} */ ([el, shown(el)]));
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
      const [ea, ra] = rects[i], [eb, rb] = rects[j];
      if (ea.contains(eb) || eb.contains(ea)) continue;
      const hit = ra.some((a) => rb.some((b) => {
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        return w > 4 && h > 4 && w * h > 0.3 * Math.min(a.width * a.height, b.width * b.height);
      }));
      if (hit) add("overlap", "warn", `"${text(ea).slice(0, 30)}" and "${text(eb).slice(0, 30)}" are drawn on top of each other`, ea);
    }
    // The enlarged next tile and its arrow reach above their row: they may not cover the words around it ("Full build",
    // its changes button, Buy now; weekly screen review 2027-01-02). Its own labels sit on the tile on purpose.
    /** Where an element's own words are painted (a title's box is as wide as its card). @param {Element} el */
    const words = (el) => [...el.childNodes].filter((n) => n.nodeType === 3 && (n.nodeValue ?? "").trim()).flatMap((n) => {
      const r = doc.createRange();
      r.selectNodeContents(n);
      return [...r.getClientRects()];
    });
    for (const art of doc.querySelectorAll(".slot.nx > img, .slot.nx > svg")) {
      if (!visible(art)) continue;
      const a = art.getBoundingClientRect(), slot = art.closest(".slot");
      const under = leaves.find((el) => !slot?.contains(el) && words(el).some((b) =>
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3));
      if (under) { add("next-covers-text", "warn", `The next item's picture covers "${text(under).slice(0, 40)}"`, under); break; }
    }

    // 9. Inside the app (Nico 2026-12-04): nothing that only makes sense on the website, like "Get the app". The app's
    // page script marks the site with <html data-app>; the companion and replay windows are always the app.
    const inApp = doc.documentElement.hasAttribute("data-app") || /\/(companion|replay|index)\.html$/.test(doc.location?.pathname ?? "");
    if (inApp) {
      for (const el of doc.querySelectorAll('a[href*="/download"], a, button')) {
        if (!visible(el)) continue;
        if (el.matches('a[href*="/download"]') || /\b(get|download) (the|our) app\b/i.test(text(el)))
          add("site-only-in-app", "error", `The app shows a website-only "${text(el).slice(0, 40) || "download"}" link`, el);
      }
    }
    // A scroll bar for a few pixels: the page scrolls, but there's next to nothing below the fold.
    const se = doc.scrollingElement;
    if (se && se.scrollHeight - se.clientHeight > 0 && se.scrollHeight - se.clientHeight <= 24)
      add("needless-scroll", "flag", `The page scrolls by only ${se.scrollHeight - se.clientHeight}px, so a scroll bar shows for almost nothing`);
    for (const el of [...doc.querySelectorAll("body *")].slice(0, 3000)) {
      const st = getComputedStyle(el);
      if (/scroll/.test(st.overflowY) && el.scrollHeight <= el.clientHeight && el.clientHeight > 40 && visible(el))
        add("needless-scroll", "flag", "A box always shows a scroll bar (overflow: scroll) though its content fits", el);
    }

    // 10. Fresh-eyes pass 2026-12-05 (Nico 2026-12-03: over-flag). Each is a "warn" or "flag": none can fail a test.
    // A champion's internal id instead of its name ("Belveth", "Monkey King": Aurora's champion select 2026-12-04).
    const RAW_CHAMP = /\b(Belveth|Chogath|Kaisa|Khazix|KSante|KogMaw|RekSai|Velkoz|Monkey ?King|Dr ?Mundo|FiddleSticks|Leblanc)\b/;
    for (const el of leaves) {
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ");
      const m = RAW_CHAMP.exec(own);
      if (m) add("champion-id-shown", "warn", `Shows the champion id "${m[1]}" instead of its name`, el);
    }
    // The dead-shop box with nothing in it: its item pictures all failed and were dropped (Janna 8:09 2026-12-04).
    for (const el of doc.querySelectorAll(".deadshop")) if (visible(el) && !hasPicture(el) && !text(el)) add("empty-dead-shop", "warn", "The green buy-now box is empty: no item to buy shows", el);
    // "Buy" or "Sell" with no item after it (Janna 0:05 2026-12-04: the item's picture didn't load).
    for (const el of doc.querySelectorAll("#items .cue, #quick .cue")) if (visible(el) && /^(Buy|Sell)$/i.test(text(el)) && !hasPicture(el)) add("action-without-item", "warn", `"${text(el)}" with no item after it`, el);
    // "Pick now" over no cards: right after a pick (Aurora 0:23), or with every augment taken (Janna 18:50, level 18).
    const augHead = doc.getElementById("augHead");
    if (augHead && visible(augHead) && /^(Pick now|Augment offer)$/i.test(text(augHead)) && ![...doc.querySelectorAll("#augs .offer .card")].some(visible))
      add("pick-now-empty", "warn", `The heading says "${text(augHead)}" but no augment card is on screen`, augHead);
    // A word split across two lines ("Stormsurg / e" in the champion page's Full build, 2026-12-05).
    let wordsSeen = 0;
    for (const el of leaves) {
      if (wordsSeen > 3000) break;
      for (const n of el.childNodes) {
        if (n.nodeType !== 3) continue;
        const s = n.textContent ?? "", re = /[^\s\-–—/]{5,}/g;
        for (let m; (m = re.exec(s)) && wordsSeen++ <= 3000;) {
          const r = doc.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
          const lines = new Set([...r.getClientRects()].filter((b) => b.width > 1).map((b) => Math.round(b.top)));
          if (lines.size > 1) { add("word-broken", "flag", `"${m[0]}" is split across two lines`, el); break; }
        }
      }
    }

    // 7. Augment offer: one clear call per card, and the line under the cards agrees with the cards.
    const read = readAsPlayer(doc);
    for (const p of read.confused) add("player-confused", "error", p);
    return out;
  }

  /** @typedef {{ name: string, labels: string[], calls: string[], score: string }} PlayerCard */
  /** @typedef {{ screen: string, cards: PlayerCard[], line: string, decision: { take: string | null, reroll: string[] } | null, next: string | null, nextSlots: number, owned: number, confused: string[], said: string[] }} PlayerRead */

  // A pretend player: only what's visible, the way a player glancing at the second screen reads it.
  /** @param {Document} doc @returns {PlayerRead} */
  function readAsPlayer(doc = document) {
    /** @type {string[]} */
    const confused = [], said = [];
    const heads = [...doc.querySelectorAll("h1, h2, .hero .title, .hero .sub")].filter(visible).map(text);
    const screen = doc.querySelector("#augs") && visible(/** @type {Element} */ (doc.querySelector("#augs"))) ? "game"
      : doc.querySelector(".review, #mattered") ? "review" : heads.some((h) => /champion select|pick/i.test(h)) ? "pick" : "other";

    // --- the augment cards on offer
    const offer = [...doc.querySelectorAll("#augs .offer")].find(visible);
    /** @type {PlayerCard[]} */
    const cards = offer ? [...offer.querySelectorAll(".card")].filter(visible).map((c) => ({
      name: text(c.querySelector(".name")),
      labels: [...c.querySelectorAll(".badge, .cue")].filter(visible).map(text).filter(Boolean),
      // the card's call is its badge (Take / Reroll); its cues are tags that can hold augment names ("Take'em Down Down
      // Down" on a synergy tag read as Take: Riven 2026-12-13, "Blade Waltz says both Take and Reroll")
      calls: [...c.querySelectorAll(".badge")].filter(visible).map(text).filter(Boolean),
      score: text(c.querySelector(".num")),
    })) : [];
    const line = offer ? [...offer.querySelectorAll(":scope > .cue")].filter(visible).map(text).join(" | ") : "";
    /** @type {{ take: string | null, reroll: string[] } | null} */
    let decision = null;
    if (cards.length) {
      const says = (/** @type {PlayerCard} */ c, /** @type {RegExp} */ re) => c.calls.some((l) => re.test(l));
      const takes = cards.filter((c) => says(c, /\bTake\b(?!')/i)), rerolls = cards.filter((c) => says(c, /\bReroll\b/i));
      for (const c of cards) {
        if (!c.name) confused.push("An offered card has no name");
        if (says(c, /\bTake\b(?!')/i) && says(c, /\bReroll\b/i)) confused.push(`"${c.name}" says both Take and Reroll`);
      }
      const names = cards.map((c) => c.name).filter(Boolean);
      if (new Set(names).size < names.length) confused.push(`The same card shows twice: ${names.join(", ")}`);
      // The line under the cards names the card to take ("... then take X", "Take X, no reroll").
      // A card's own name wins over the comma cut, since names can hold commas ("No Mana, No Problem": Aurora 2026-12-04).
      const tail = line.replace(/^.*(?:then|→) /i, "");
      const after = /take (.+)$/i.exec(tail)?.[1]?.toLowerCase() ?? "";
      const named = [...names].sort((a, b) => b.length - a.length).find((n) => after.startsWith(n.toLowerCase()));
      const lineTake0 = named ?? /take (.+?)(?:,| no reroll|$)/i.exec(tail)?.[1]?.trim() ?? null;
      const BEST = /best (?:card )?on screen/i;
      const lineTake = lineTake0 && BEST.test(lineTake0) ? null : lineTake0;
      const lineRerolls = /reroll the (\d+) marked cards/i.exec(line)?.[1] ?? (/reroll the marked card/i.test(line) ? "1" : null);
      const either = /\bEither\b/.test(line);
      // exactly one card may say Take (Nico 2026-12-19), a near tie included: its "Either" line names the tie-break card
      if (takes.length > 1) confused.push(`${takes.length} cards say Take (${takes.map((c) => c.name).join(", ")}): only one may${either ? "" : ", and nothing says which one"}`);
      if (takes.length === 0 && !lineTake && !BEST.test(line) && cards.length >= 2 && !isPublic(doc)) confused.push("No card says Take and no line says what to take");
      if (lineTake && takes.length && !takes.some((c) => lineTake.toLowerCase().startsWith(c.name.toLowerCase()) || c.name.toLowerCase() === lineTake.toLowerCase()))
        confused.push(`The line says "take ${lineTake}" but the card marked Take is ${takes.map((c) => `"${c.name}"`).join(" and ")}`);
      if (lineTake && rerolls.some((c) => lineTake.toLowerCase() === c.name.toLowerCase())) confused.push(`The line says "${line}" but the "${lineTake}" card says Reroll (cards: ${cards.map((c) => `${c.name} [${c.labels.join(", ") || "-"}]`).join("; ")})`);
      if (lineRerolls && Number(lineRerolls) !== rerolls.length) confused.push(`The line says to reroll ${lineRerolls} marked card(s) but ${rerolls.length} card(s) say Reroll`);
      if (/no reroll/i.test(line) && rerolls.length) confused.push(`The line says "no reroll" but ${rerolls.map((c) => `"${c.name}"`).join(", ")} says Reroll`);
      // "then take the best card on screen": the player takes the card with the highest number on it.
      const bestOnScreen = BEST.test(line) ? [...cards].filter((c) => !says(c, /\bReroll\b/i)).sort((x, y) => (parseFloat(y.score.replace(/^\s*≈\s*/, "")) || -1) - (parseFloat(x.score.replace(/^\s*≈\s*/, "")) || -1))[0]?.name ?? null : null;
      // Take on a lower number than a card it doesn't take reads as a mistake, unless the numbers say they're even (≈,
      // shown before the number: "≈58").
      const even = (/** @type {PlayerCard} */ c) => c.score.trim().startsWith("≈");
      const num = (/** @type {PlayerCard} */ c) => parseFloat(c.score.replace(/^\s*≈\s*/, ""));
      for (const t of takes) for (const c of cards) if (c !== t && !says(c, /\bTake\b(?!')/i) && !(even(t) && even(c)) && num(c) > num(t))
        confused.push(`"${t.name}" says Take on ${t.score} but "${c.name}" shows the higher ${c.score}`);
      const take = takes.length === 1 ? takes[0].name : bestOnScreen ?? lineTake ?? (takes.length ? takes[0].name : null);
      decision = { take, reroll: rerolls.map((c) => c.name) };
      said.push(rerolls.length ? `I reroll ${rerolls.map((c) => c.name).join(" and ")}, then take ${take ?? "?"}` : `I take ${take ?? "?"}`);
    }

    // --- the item path: the ringed tile is what I'm building
    const slots = [...doc.querySelectorAll("#items .path .slot")].filter(visible);
    const nx = slots.filter((s) => s.classList.contains("nx"));
    const owned = slots.filter((s) => s.classList.contains("own")).length;
    if (nx.length > 1) confused.push(`${nx.length} items are ringed as the one to build next`);
    if (nx.some((s) => s.classList.contains("own"))) confused.push("The item ringed as next is one I already own");
    // The row reads left to right as I buy (Nico 2026-12-22): the ringed item is the first one I don't own.
    const firstOpen = slots.find((s) => !s.classList.contains("own"));
    if (nx.length === 1 && firstOpen && firstOpen !== nx[0]) confused.push("The item ringed as next isn't the first one I haven't bought");
    const buyNow = [...doc.querySelectorAll("#items .cue")].filter(visible).some((c) => /^Buy now$/i.test(text(c)));
    if (buyNow && !nx.length) confused.push('"Buy now" shows but no item is ringed to buy');
    const imgOf = (/** @type {Element} */ s) => s.querySelector("img")?.getAttribute("src") ?? "";
    // The item's id as the game reports it (the engine's own mapping: The Collector's picture is 667666, the game says 6676).
    const E = /** @type {any} */ (doc.defaultView ?? window).DeepEngine;
    // A picture the engine can't map (Shaco 2026-12-18: a ringed tile whose picture wasn't an item id file) gives NaN:
    // then the file name's number, else no id at all, never "NaN"
    const idOf = (/** @type {string} */ src) => {
      const e = E?.itemId ? Number(E.itemId(src)) : NaN;
      const f = Number(/(\d+)\.(?:png|webp)/.exec(src)?.[1] ?? NaN) % 10000;
      return Number.isFinite(e) && e > 0 ? e : Number.isFinite(f) && f > 0 ? f : null;
    };
    const nid = nx[0] ? idOf(imgOf(nx[0])) : null;
    const next = nid !== null ? String(nid) : null;
    if (slots.length) said.push(next ? `I build item ${next} next` : nx.length ? "I build the ringed item next" : owned === slots.length ? "My build is done" : "I don't know which item to build next");
    if (slots.length && !nx.length && owned < slots.length) confused.push("No item is ringed as next though the build isn't done");
    // The change line and the item behind Buy now's arrow name the ringed item (Nico 2026-12-24: the build's change was
    // announced against the wrong item, and "buy Recurve Bow" never said what for)
    const chg = [...doc.querySelectorAll("#items .chg")].filter(visible)[0];
    const [to, from] = (chg?.getAttribute("data-chg") ?? "").split(",").map(Number);
    if (chg && nid !== null && to !== nid % 10000) confused.push(`The change line says item ${to} is next but the ringed item is ${nid}`);
    if (chg && to === from) confused.push("The change line shows the same item as new and old");
    const goal = [...doc.querySelectorAll("#items .deadshop .goal")].filter(visible)[0]?.getAttribute("data-goal");
    if (goal && nid !== null && Number(goal) !== nid % 10000) confused.push(`Buy now points to item ${goal} but the ringed item is ${nid}`);
    const ids = slots.map((s) => idOf(imgOf(s))).filter(Boolean);
    if (new Set(ids).size < ids.length) confused.push("The same item shows twice in the build path");

    return { screen, cards, line, decision, next, nextSlots: nx.length, owned, confused, said };
  }

  /** @param {Document} doc */
  const isPublic = (doc) => !(/** @type {Window & { DEEPARAM_OWNER?: boolean }} */ (doc.defaultView ?? window)).DEEPARAM_OWNER;

  // The player's decision against what the app meant (one shown.jsonl line). names: augment id -> name.
  /** @param {PlayerRead} read @param {any} shown @param {(id: number) => string} [names] @returns {string[]} */
  function compare(read, shown, names) {
    /** @type {string[]} */
    const out = [];
    const nm = (/** @type {number} */ id) => (names ? names(id) : String(id));
    if (shown?.kind === "augs" && read.decision) {
      const want = (shown.take ?? []).map(nm);
      if (want.length === 1 && read.decision.take && read.decision.take !== want[0])
        out.push(`The app meant "take ${want[0]}" but a player reading the screen would take "${read.decision.take}"`);
      if (shown.reroll != null && !read.decision.reroll.includes(nm(shown.reroll)))
        out.push(`The app meant "reroll ${nm(shown.reroll)}" but the screen doesn't say to reroll it`);
    }
    if (shown?.kind === "items" && read.nextSlots === 1 && shown.next > 0 && read.next && Number(read.next) % 10000 !== shown.next % 10000)
      out.push(`The app meant "build item ${shown.next} next" but the ringed item is ${read.next}`);
    return out;
  }

  // The shopkeeper's view of the screen: everything it tells you to buy or sell right now, against your gold and your six
  // slots (Nico 2026-12-22: "a thread pretend to use app as a player relying on app to make decisions"). Prices come from
  // the shop's recipes, not from the app's engine, so a wrong engine answer shows too.
  // game: the showGame call; recipes: /data/damage-types.json `recipes` (id -> [name, price, parts]).
  /** @param {{ t?: number, gold?: number, items?: number[] }} game @param {Record<string, [string, number, number[]]>} recipes @param {Document} [doc] */
  function shop(game, recipes, doc = document) {
    const cost = (/** @type {number} */ i) => recipes[i]?.[1] ?? 0, kids = (/** @type {number} */ i) => recipes[i]?.[2] ?? [];
    const isStat = (/** @type {number} */ i) => i === 220000 || i === 6032; // the Stat Bonus anvil: no slot, 750 gold
    const name = (/** @type {number} */ i) => (isStat(i) ? "Stat Bonus" : recipes[i]?.[0] ?? `#${i}`);
    const ids = (/** @type {Element} */ el, /** @type {string} */ a) => (el.getAttribute(a) ?? "").split(",").filter(Boolean).map(Number);
    /** @type {UiFinding[]} */
    const findings = [];
    const add = (/** @type {string} */ rule, /** @type {string} */ t) => findings.push({ rule, level: "error", text: t });
    // the companion's Items box (the strip above augment cards repeats its green box)
    const root = doc.getElementById("items");
    const els = [...(root?.querySelectorAll("[data-buy], [data-sell]") ?? [])].filter(visible);
    const lists = els.filter((e) => e.matches(".startbox, .deadshop, .do") && e.hasAttribute("data-buy"));
    if (lists.length > 1) add("two-buy-lists", `Two lists say what to buy: ${lists.map((e) => ids(e, "data-buy").map(name).join(" + ")).join(" and ")}`);
    let inv = (game.items ?? []).map((i) => i % 10000).filter((i) => cost(i) > 0 && !isStat(i));
    let gold = game.gold ?? 0;
    const start = gold;
    /** @type {{ do: "buy" | "sell", id: number }[]} */
    const did = [];
    // the first seconds, before the game hands out the starting gold: the start list is a plan, not a purchase
    if (!gold && (game.t ?? 0) < 60) return { findings, did, inv, gold, said: [], start };
    for (const id of els.flatMap((e) => ids(e, "data-sell"))) {
      const j = inv.indexOf(id);
      if (j < 0) { add("sells-unheld", `The screen says to sell ${name(id)}, which isn't in the inventory`); continue; }
      inv.splice(j, 1);
      gold += Math.round(cost(id) * 0.7);
      did.push({ do: "sell", id });
    }
    // what's still to pay for an item, using up the parts held (as the shop does)
    /** @param {number} id @param {number[]} pool @returns {number} */
    const due = (id, pool) => { const j = pool.indexOf(id); if (j >= 0) { pool.splice(j, 1); return 0; } return cost(id) - kids(id).reduce((sum, c) => sum + cost(c) - due(c, pool), 0); };
    let spent = 0;
    for (const el of els) for (const id of ids(el, "data-buy")) {
      const eats = id >= 2138 && id <= 2140; // an elixir is drunk on the spot
      const pool = [...inv];
      const price = isStat(id) ? 750 : eats ? 500 : cost(id) - kids(id).reduce((sum, c) => sum + cost(c) - due(c, pool), 0);
      spent += price;
      if (spent > gold + 1) { add("over-gold", `The screen spends ${spent} gold with ${Math.round(gold)}: ${name(id)} (${price}) doesn't fit after the rest`); spent -= price; continue; }
      if (!isStat(id) && !eats) {
        if (cost(id) >= 2000 && inv.includes(id)) add("buys-owned", `The screen says to buy ${name(id)}, which is already in the inventory`);
        if (pool.length + 1 > 6) { add("no-slot", `The screen says to buy ${name(id)} with six full slots (${inv.map(name).join(", ")})`); spent -= price; continue; }
        inv = [...pool, id];
      }
      did.push({ do: "buy", id });
    }
    return { findings, did, inv, gold: gold - spent, said: did.map((d) => `I ${d.do} ${name(d.id)}`), start };
  }

  /** @type {any} */ (window).DeepUiChecks = { check, readAsPlayer, compare, shop, visible };
})();
