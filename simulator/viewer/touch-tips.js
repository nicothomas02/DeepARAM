// @ts-check
// Touch screens have no hover, so the viewer's hover tips (title attributes) also open by touch, the same way as on
// the site (web/src/lib/touch-tip.ts, components/TouchTips.tsx): one bubble, one open at a time, closed by a tap
// outside, a second tap, Escape or scrolling. Nico 2026-12-11: "cursor hover functionality replaced with something
// similar on mobile/touchscreen". A mouse never reaches this: desktop keeps its titles as they were.
//
// What a tap reveals:
//   action - a control with a title (Random, Settings, the Fight buttons, a label's Patch): the tap does its job as
//            before; a long press shows the title instead.
//   title  - any other element with a title: the tap shows it.
(function () {
  "use strict";
  var LONG_PRESS = 450;
  var ID = "touch-tip";
  var INTERACTIVE =
    'a[href], button, input, select, textarea, label, summary, [role="button"], [role="tab"], [role="switch"], [role="radio"], [role="checkbox"], [role="menuitem"], [role="link"], [contenteditable="true"]';

  var style = document.createElement("style");
  style.textContent =
    ".touch-tip{position:fixed;z-index:75;width:max-content;max-width:min(18rem,calc(100vw - 24px));padding:.55rem .7rem;" +
    "border:1px solid var(--line);border-radius:8px;background:var(--raised);color:var(--fg);" +
    "box-shadow:0 10px 24px -14px rgb(0 0 0/.6);font:400 .875rem/1.45 system-ui,sans-serif;text-align:left;" +
    "white-space:normal;overflow-wrap:break-word;animation:touch-tip-in .14s ease-out both}" +
    "@keyframes touch-tip-in{from{opacity:0;transform:translateY(-3px)}}" +
    "@media (prefers-reduced-motion:reduce){.touch-tip{animation:none}}";
  document.head.appendChild(style);

  /** @typedef {{ el: Element, text: string, action: boolean }} Trigger */
  // The nearest titled element a tap on target should reveal, and whether it's a control (long press) or not (tap).
  /** @param {EventTarget | null} t @returns {Trigger | null} */
  function findTrigger(t) {
    var target = /** @type {Element | null} */ (t);
    if (!target || !target.closest || target.closest(".touch-tip, [data-no-touch-tip]")) return null;
    var el = target.closest("[title]");
    if (!el || el === document.body || el === document.documentElement) return null;
    var text = (el.getAttribute("title") || "").trim();
    if (!text) return null;
    return { el: el, text: text, action: !!el.closest(INTERACTIVE) || !!el.querySelector("select, input, textarea") };
  }

  // Under the trigger (above when there's no room), centred on it, kept gap px inside the screen on both sides.
  /** @param {DOMRect} r @param {number} w @param {number} h @param {number} vw @param {number} vh @param {number} gap */
  function place(r, w, h, vw, vh, gap) {
    var above = r.bottom + 8 + h > vh - gap && r.top - 8 - h >= gap;
    var left = Math.max(gap, Math.min((r.left + r.right) / 2 - w / 2, vw - w - gap));
    return { left: Math.round(left), top: Math.round(above ? r.top - 8 - h : r.bottom + 8) };
  }

  /** @type {HTMLDivElement | null} */
  var bubble = null;
  /** @type {Element | null} */
  var current = null;

  function hide() {
    if (current) {
      var was = current.getAttribute("data-tt-described");
      if (was) current.setAttribute("aria-describedby", was);
      else current.removeAttribute("aria-describedby");
      current.removeAttribute("data-tt-described");
    }
    current = null;
    if (bubble) bubble.remove();
    bubble = null;
  }

  /** @param {Element} el @param {string} text */
  function show(el, text) {
    hide();
    current = el;
    var was = el.getAttribute("aria-describedby");
    if (was) el.setAttribute("data-tt-described", was);
    el.setAttribute("aria-describedby", was ? was + " " + ID : ID);
    bubble = document.createElement("div");
    bubble.className = "touch-tip";
    bubble.id = ID;
    bubble.setAttribute("role", "tooltip");
    bubble.textContent = text;
    bubble.style.visibility = "hidden";
    bubble.style.left = "0px";
    bubble.style.top = "0px";
    document.body.appendChild(bubble);
    var b = bubble.getBoundingClientRect();
    var p = place(el.getBoundingClientRect(), b.width, b.height, document.documentElement.clientWidth || innerWidth, innerHeight, 12);
    bubble.style.left = p.left + "px";
    bubble.style.top = p.top + "px";
    bubble.style.visibility = "";
  }

  var touch = false; // the coming click is a finger's (or a pen's), not a mouse's or a key's
  var press = 0;
  /** @type {Element | null} */
  var pressed = null; // a long press opened this control's tip: swallow the click that follows
  /** @type {{ x: number, y: number } | null} */
  var start = null;

  document.addEventListener("pointerdown", function (e) {
    touch = e.pointerType === "touch" || e.pointerType === "pen";
    clearTimeout(press);
    pressed = null;
    if (!touch) return;
    var t = findTrigger(e.target);
    if (!t || !t.action) return;
    start = { x: e.clientX, y: e.clientY };
    var trig = t;
    press = setTimeout(function () {
      pressed = trig.el;
      show(trig.el, trig.text);
    }, LONG_PRESS);
  }, true);
  document.addEventListener("pointermove", function (e) {
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) clearTimeout(press);
  }, true);
  function up() {
    clearTimeout(press);
    start = null;
  }
  document.addEventListener("pointerup", up, true);
  document.addEventListener("pointercancel", up, true);
  // A long press on a phone also opens the browser's own menu: not over a control whose tip it shows.
  document.addEventListener("contextmenu", function (e) {
    if (touch && pressed && pressed.contains(/** @type {Node} */ (e.target))) e.preventDefault();
  }, true);
  document.addEventListener("click", function (e) {
    if (!touch) {
      if (current && !(bubble && bubble.contains(/** @type {Node} */ (e.target)))) hide();
      return;
    }
    touch = false;
    var target = /** @type {Node} */ (e.target);
    if (pressed) {
      if (pressed.contains(target)) {
        e.preventDefault();
        e.stopPropagation();
      }
      pressed = null;
      return;
    }
    var t = findTrigger(target);
    if ((bubble && bubble.contains(target)) || (t && current === t.el)) {
      hide();
      return;
    }
    if (t && !t.action) {
      show(t.el, t.text);
      return;
    }
    hide();
  }, true);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") hide();
  });
  addEventListener("scroll", hide, { passive: true, capture: true });
  addEventListener("resize", hide);
})();
