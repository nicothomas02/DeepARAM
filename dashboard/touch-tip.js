// Touch screens have no hover, so My Stats' hover tips (title attributes on badges, scores, icons and dates) also open
// by touch, the way the site does it (web/src/lib/touch-tip.ts, web/src/components/TouchTips.tsx): one bubble, one at
// a time, closed by a tap outside, a second tap, Escape or scrolling. A tip on something that only explains opens on a
// tap; a tip on a link or button keeps the tap for its job and shows on a long press. A mouse never reaches this.
// Nico 2026-12-11: hover functionality replaced with something similar on touch screens.
(() => {
  const INTERACTIVE = 'a[href], button, input, select, textarea, label, summary, [role="button"], [role="tab"]';
  const LONG_PRESS = 450;
  const bubble = document.createElement("div");
  bubble.className = "touch-tip";
  bubble.id = "touch-tip";
  bubble.setAttribute("role", "tooltip");
  bubble.hidden = true;
  /** @type {Element | null} */
  let current = null;

  /** The nearest tip a tap on `target` reveals: info (opens on a tap) or action (opens on a long press).
   *  @param {EventTarget | null} target @returns {{ el: Element, text: string, action: boolean } | null} */
  function find(target) {
    if (!(target instanceof Element)) return null;
    if (target.closest(".touch-tip, #tooltip")) return null;
    const el = target.closest("[data-tip], [title]");
    if (!el || el === document.body || el === document.documentElement) return null;
    const text = (el.getAttribute("data-tip") || el.getAttribute("title") || "").trim();
    if (!text) return null;
    return { el, text, action: !!el.closest(INTERACTIVE) };
  }

  function hide() {
    if (current) current.removeAttribute("aria-describedby");
    current = null;
    bubble.hidden = true;
  }

  /** Under the trigger (above when there's no room), centred on it, 12 px inside the screen.
   *  @param {Element} el @param {string} text */
  function show(el, text) {
    if (!bubble.isConnected) document.body.appendChild(bubble);
    window.dashTipClose?.();
    hide();
    current = el;
    el.setAttribute("aria-describedby", "touch-tip");
    bubble.textContent = text;
    bubble.hidden = false;
    const r = el.getBoundingClientRect();
    const b = bubble.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || innerWidth;
    const above = r.bottom + 8 + b.height > innerHeight - 12 && r.top - 8 - b.height >= 12;
    bubble.style.left = Math.round(Math.max(12, Math.min((r.left + r.right) / 2 - b.width / 2, vw - b.width - 12))) + "px";
    bubble.style.top = Math.round(above ? r.top - 8 - b.height : r.bottom + 8) + "px";
  }

  let touch = false;
  let press = 0;
  /** @type {Element | null} */
  let pressed = null;
  /** @type {{ x: number, y: number } | null} */
  let start = null;
  document.addEventListener("pointerdown", (e) => {
    touch = e.pointerType === "touch" || e.pointerType === "pen";
    clearTimeout(press);
    pressed = null;
    if (!touch) return;
    const t = find(e.target);
    if (!t || !t.action) return;
    start = { x: e.clientX, y: e.clientY };
    press = setTimeout(() => {
      pressed = t.el;
      show(t.el, t.text);
    }, LONG_PRESS);
  }, true);
  document.addEventListener("pointermove", (e) => {
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) clearTimeout(press);
  }, true);
  document.addEventListener("pointerup", () => {
    clearTimeout(press);
    start = null;
  }, true);
  document.addEventListener("click", (e) => {
    if (!touch) return;
    touch = false;
    const target = /** @type {Element} */ (e.target);
    // a chart's own tip (app.js) closes on a tap anywhere but its chart
    if (!(target instanceof Element && target.closest("[data-chart-tip]"))) window.dashTipClose?.();
    if (pressed) {
      // a long press showed this control's tip: the click that follows doesn't also press it
      if (pressed.contains(target)) {
        e.preventDefault();
        e.stopPropagation();
      }
      pressed = null;
      return;
    }
    const t = find(target);
    if (t && !t.action && current !== t.el) {
      show(t.el, t.text);
      return;
    }
    hide();
  }, true);
  // A long press shows the tip, not the browser's copy or link menu.
  document.addEventListener("contextmenu", (e) => {
    if (pressed) e.preventDefault();
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide();
  });
  addEventListener("scroll", hide, { passive: true, capture: true });
  addEventListener("resize", hide);
  window.touchTipClose = hide;
})();
