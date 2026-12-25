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
      input.addEventListener("input", apply);
      picker.addEventListener("pointerdown", show);
      picker.addEventListener("pointerover", show);
      picker.addEventListener("focusin", show);
      new MutationObserver(apply).observe(picker, { childList: true });
      apply();
    });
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
