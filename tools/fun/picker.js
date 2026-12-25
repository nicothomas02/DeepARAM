// Item and augment pickers on the calculators (round 3 sweep, 2026-12-07: one-per-line lists ran ~3,000 px on
// phones). Phones show them as an icon grid (style.css); this adds what a grid needs: a search box above each long
// picker (the input sits in the page, data-for names its picker) and, under it, the name of the icon last touched,
// hovered or focused, since a phone has no hover. Pickers redraw on every change, so the filter is re-applied.
(function () {
  "use strict";
  /** @param {string} s */
  function fold(s) { return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
  function setup() {
    var inputs = /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll("input.picker-search[data-for]"));
    inputs.forEach(function (input) {
      var found = document.getElementById(/** @type {string} */ (input.dataset.for));
      if (!found) return;
      var picker = found;
      var caption = document.createElement("p");
      caption.className = "picker-name muted small";
      caption.setAttribute("aria-hidden", "true");
      picker.after(caption);
      function apply() {
        var q = fold(input.value.trim());
        var picks = /** @type {NodeListOf<HTMLElement>} */ (picker.querySelectorAll(".pick"));
        // A short list needs no search, and a very short one fits in one row with its names (round 4, 2026-12-10).
        input.hidden = picks.length < 13 && !q;
        var short = picks.length > 0 && picks.length <= 6;
        picker.classList.toggle("picker-short", short);
        caption.hidden = short;
        if (short) picker.style.setProperty("--picks", String(picks.length)); else picker.style.removeProperty("--picks");
        picks.forEach(function (p) { p.hidden = !!q && fold(p.textContent || "").indexOf(q) < 0; });
      }
      /** @param {Event} e */
      function show(e) {
        var p = e.target instanceof Element ? e.target.closest(".pick") : null;
        var span = p && p.querySelector("span");
        if (!span) return;
        var tier = span.querySelector(".tier");
        var name = (span.firstChild && span.firstChild.nodeType === 3 ? span.firstChild.nodeValue : span.textContent) || "";
        caption.textContent = tier && tier.textContent ? name + " · " + tier.textContent : name;
      }
      input.addEventListener("input", function () { apply(); rove(picker); });
      picker.addEventListener("pointerdown", show);
      picker.addEventListener("pointerover", show);
      picker.addEventListener("focusin", show);
      new MutationObserver(apply).observe(picker, { childList: true });
      apply();
    });
    document.querySelectorAll(".picker").forEach(function (p) { roving(/** @type {HTMLElement} */ (p)); });
  }

  // Each picker is one Tab stop (2026-12-25): Tab goes past the grid in one press instead of once per icon, and the
  // arrow keys move inside it (left and right in reading order, up and down to the nearest icon in the row above or
  // below, Home and End to the ends). The icon last focused keeps the stop, by its place in the list, so a redraw after
  // a pick doesn't move it. Clicks and taps work as before.
  /** @param {HTMLElement} picker @returns {HTMLElement[]} */
  function usable(picker) {
    return /** @type {HTMLElement[]} */ (Array.prototype.slice.call(picker.querySelectorAll(".pick"))).filter(function (p) {
      return !p.hidden && !(/** @type {HTMLButtonElement} */ (p).disabled);
    });
  }
  /** @param {HTMLElement} picker */
  function rove(picker) {
    var all = /** @type {HTMLElement[]} */ (Array.prototype.slice.call(picker.querySelectorAll(".pick")));
    var ok = usable(picker);
    var at = Number(picker.dataset.at || 0);
    var stop = ok.filter(function (p) { return p === document.activeElement; })[0] ||
      ok.filter(function (p) { return all.indexOf(p) >= at; })[0] || ok[ok.length - 1];
    all.forEach(function (p) { p.tabIndex = p === stop ? 0 : -1; });
  }
  /** @param {HTMLElement} picker */
  function roving(picker) {
    picker.addEventListener("focusin", function (e) {
      var p = e.target instanceof Element ? e.target.closest(".pick") : null;
      if (!p) return;
      picker.dataset.at = String(Array.prototype.indexOf.call(picker.querySelectorAll(".pick"), p));
      rove(picker);
    });
    picker.addEventListener("keydown", function (e) {
      var cur = e.target instanceof Element ? /** @type {HTMLElement | null} */ (e.target.closest(".pick")) : null;
      if (!cur || e.altKey || e.ctrlKey || e.metaKey) return;
      var ok = usable(picker);
      var i = ok.indexOf(cur);
      var rtl = getComputedStyle(picker).direction === "rtl";
      var key = e.key === "ArrowLeft" ? (rtl ? "next" : "prev") : e.key === "ArrowRight" ? (rtl ? "prev" : "next") : e.key;
      /** @type {HTMLElement | undefined} */
      var to;
      if (key === "next") to = ok[i + 1];
      else if (key === "prev") to = i > 0 ? ok[i - 1] : undefined;
      else if (key === "Home") to = ok[0];
      else if (key === "End") to = ok[ok.length - 1];
      else if (key === "ArrowDown" || key === "ArrowUp") {
        var down = key === "ArrowDown", top = cur.offsetTop, left = cur.offsetLeft;
        var rows = ok.filter(function (p) { return down ? p.offsetTop > top + 2 : p.offsetTop < top - 2; });
        var row = rows.length ? (down ? Math.min : Math.max).apply(null, rows.map(function (p) { return p.offsetTop; })) : null;
        rows.filter(function (p) { return Math.abs(p.offsetTop - /** @type {number} */ (row)) <= 2; }).forEach(function (p) {
          if (!to || Math.abs(p.offsetLeft - left) < Math.abs(to.offsetLeft - left)) to = p;
        });
      } else return;
      e.preventDefault();
      if (to) to.focus();
    });
    // After the search box's observer (setup), so the stop never lands on an icon the search just hid.
    new MutationObserver(function () { rove(picker); }).observe(picker, { childList: true });
    rove(picker);
  }
  // Picking or removing redraws the whole row, which dropped a keyboard user's place to the top of the page: focus
  // moves to the button now in the same spot, or the nearest one that can take it.
  document.addEventListener("click", function (e) {
    var btn = e.target instanceof Element ? e.target.closest("button") : null;
    var box = btn && btn.parentElement;
    if (!btn || !box || !box.id || document.activeElement !== btn) return;
    var at = Array.prototype.indexOf.call(box.children, btn);
    var pressed = btn, row = box;
    setTimeout(function () {
      var now = document.activeElement;
      if (pressed.isConnected || (now && now !== document.body)) return;
      var all = /** @type {HTMLButtonElement[]} */ (Array.prototype.slice.call(row.children));
      var next = all.slice(at).concat(all.slice(0, at).reverse()).filter(function (b) { return !b.disabled && !b.hidden; })[0];
      // The last filled slot was emptied: the row has nothing to hold focus, so the list under it takes it.
      if (!next && row.parentElement) next = /** @type {HTMLButtonElement} */ (row.parentElement.querySelector(".pick:not(:disabled)"));
      if (next) next.focus({ preventScroll: true });
    }, 0);
  }, true);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup); else setup();
})();
