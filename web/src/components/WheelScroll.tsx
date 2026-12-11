"use client";

import { useEffect } from "react";

// A plain mouse wheel scrolls a sideways row (the header tabs, the champion page's section rail, tab
// strips) when the row is too wide for the window. Windows mice have no sideways scroll and those rows
// hide their scrollbar, so the tabs past the edge were out of reach. Only short rows qualify: a wide
// table keeps scrolling the page. Touchpads that already send sideways scroll are left alone, and so
// are phones and tablets.

const ROW_MAX = 160;

function sidewaysRow(from: EventTarget | null): HTMLElement | null {
  for (let el = from instanceof Element ? from : null; el && el !== document.body; el = el.parentElement) {
    if (!(el instanceof HTMLElement) || el.scrollWidth <= el.clientWidth + 1 || el.clientHeight > ROW_MAX) continue;
    const s = getComputedStyle(el);
    if (/auto|scroll/.test(s.overflowX) && !(/auto|scroll/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1)) return el;
  }
  return null;
}

export default function WheelScroll() {
  useEffect(() => {
    if (document.documentElement.dataset.device === "mobile" || !matchMedia("(pointer: fine)").matches) return;
    const hooked = new WeakSet<HTMLElement>();
    const onWheel = (e: WheelEvent) => {
      const row = e.currentTarget as HTMLElement;
      if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      if (row.scrollWidth <= row.clientWidth + 1 || row.clientHeight > ROW_MAX) return;
      const max = row.scrollWidth - row.clientWidth;
      // Wheel down moves toward the row's end, which is the left side in right-to-left languages.
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const at = Math.abs(row.scrollLeft);
      // At either end the wheel goes back to scrolling the page.
      if ((delta < 0 && at <= 0) || (delta > 0 && at >= max - 1)) return;
      e.preventDefault();
      row.scrollBy({ left: getComputedStyle(row).direction === "rtl" ? -delta : delta, behavior: "auto" });
    };
    // Each row gets its own listener the first time the pointer is over it, so the page's own
    // scrolling never waits on script.
    const onOver = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const row = sidewaysRow(e.target);
      if (!row || hooked.has(row)) return;
      hooked.add(row);
      row.addEventListener("wheel", onWheel, { passive: false });
    };
    document.addEventListener("pointerover", onOver, { passive: true });
    return () => document.removeEventListener("pointerover", onOver);
  }, []);
  return null;
}
