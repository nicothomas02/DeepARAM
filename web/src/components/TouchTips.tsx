"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CARD_EVENT, closeAll, findTrigger, onCloseAll, placeTip, type CardRequest } from "@/lib/touch-tip";

// The touch-screen side of every hover tip on the site (lib/touch-tip.ts says what a tap reveals). A mouse never
// reaches this: desktop keeps its CSS tips, titles and HoverPreview cards exactly as they were. The bubble is the
// trigger's description (aria-describedby) while it shows, and keyboard focus on a touch device opens it too, since the
// CSS tips are off there (globals.css "Touch tips").

const LONG_PRESS = 450;
const ID = "touch-tip";

type Open = { el: Element; text: string };

export default function TouchTips() {
  const [open, setOpen] = useState<Open | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const current = useRef<Element | null>(null);
  const pathname = usePathname();

  const hide = useCallback(() => {
    const el = current.current;
    if (el) {
      const was = (el as HTMLElement).dataset.ttDescribed;
      if (was) el.setAttribute("aria-describedby", was);
      else el.removeAttribute("aria-describedby");
      delete (el as HTMLElement).dataset.ttDescribed;
      if (el.hasAttribute("data-tt-expanded")) el.setAttribute("aria-expanded", "false");
      el.removeAttribute("data-tt-open");
    }
    current.current = null;
    document.documentElement.removeAttribute("data-touch-tip");
    setOpen(null);
    setPos(null);
  }, []);

  const show = useCallback(
    (el: Element, text: string) => {
      closeAll(hide);
      hide();
      current.current = el;
      const was = el.getAttribute("aria-describedby");
      if (was) (el as HTMLElement).dataset.ttDescribed = was;
      el.setAttribute("aria-describedby", was ? `${was} ${ID}` : ID);
      // A marker button says it's open; a control with its own aria-expanded (a menu, a fold) keeps its own.
      if (el.matches("button, [tabindex]") && (!el.hasAttribute("aria-expanded") || el.hasAttribute("data-tt-expanded"))) {
        el.setAttribute("aria-expanded", "true");
        el.setAttribute("data-tt-expanded", "");
      }
      el.setAttribute("data-tt-open", "");
      document.documentElement.setAttribute("data-touch-tip", "");
      setOpen({ el, text });
    },
    [hide],
  );

  // This bubble and the icon cards (HoverPreview), all closed.
  const dismiss = useCallback(() => {
    hide();
    closeAll(hide);
  }, [hide]);

  useEffect(() => onCloseAll(hide), [hide]);
  useEffect(() => hide(), [pathname, hide]);

  // Place it once it has a size: under the trigger, inside the screen on both sides.
  useLayoutEffect(() => {
    if (!open || !bubble.current) return;
    const b = bubble.current.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || innerWidth;
    setPos(placeTip(open.el.getBoundingClientRect(), b.width, b.height, vw, innerHeight));
  }, [open]);

  useEffect(() => {
    let touch = false; // the coming click is a finger's (or a pen's), not a mouse's or a key's
    let press = 0;
    let pressed: Element | null = null; // a long press opened this action's tip: swallow the click that follows
    let start: { x: number; y: number } | null = null;

    const down = (e: PointerEvent) => {
      touch = e.pointerType === "touch" || e.pointerType === "pen";
      clearTimeout(press);
      pressed = null;
      if (!touch) return;
      const t = findTrigger(e.target as Element);
      if (t?.kind !== "action") return;
      start = { x: e.clientX, y: e.clientY };
      press = window.setTimeout(() => {
        pressed = t.el;
        show(t.el, t.text);
      }, LONG_PRESS);
    };
    const move = (e: PointerEvent) => {
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) clearTimeout(press);
    };
    const up = () => {
      clearTimeout(press);
      start = null;
    };
    const click = (e: MouseEvent) => {
      if (!touch) return;
      touch = false;
      const target = e.target as Element;
      if (pressed) {
        if (pressed.contains(target)) {
          e.preventDefault();
          e.stopPropagation();
        }
        pressed = null;
        return;
      }
      const t = findTrigger(target);
      const again = t && current.current === t.el;
      if (target.closest?.(".touch-tip") || again) {
        dismiss();
        // A second tap on an info marker only closes it; on an icon in a link it goes on to the link.
        if (t?.kind === "info") {
          e.preventDefault();
          e.stopPropagation();
        }
        if (target.closest?.(".touch-tip")) e.stopPropagation();
        return;
      }
      if (!t || t.kind === "action") {
        dismiss();
        return;
      }
      if (t.kind === "info") {
        e.preventDefault();
        e.stopPropagation();
        show(t.el, t.text);
        return;
      }
      if (t.kind === "card") {
        const inLink = !!t.el.closest("a[href], button");
        if (inLink) e.preventDefault();
        dismiss();
        current.current = t.el; // a second tap on the same icon closes its card (and goes on to its link)
        const request: CardRequest = { el: t.el, fallback: () => (t.text ? show(t.el, t.text) : undefined) };
        dispatchEvent(new CustomEvent(CARD_EVENT, { detail: request }));
        return;
      }
      show(t.el, t.text);
    };
    const menu = (e: Event) => {
      // Android's long-press menu (copy, open link) would cover a tip a long press just opened.
      if (pressed && pressed.contains(e.target as Node)) e.preventDefault();
    };
    const key = (e: KeyboardEvent) => {
      touch = false;
      if (e.key === "Escape") dismiss();
    };
    // A keyboard on a touch device: the CSS tips are off there, so focus opens the bubble.
    const coarse = matchMedia("(pointer: coarse)");
    const focus = (e: FocusEvent) => {
      if (!coarse.matches) return;
      const el = e.target as Element;
      let visible = false;
      try {
        visible = el.matches(":focus-visible");
      } catch {
        visible = false;
      }
      const text = visible && el.getAttribute?.("data-tip")?.trim();
      if (text) show(el, text);
    };
    const blur = (e: FocusEvent) => {
      if (coarse.matches && current.current === e.target && !touch) hide();
    };
    const away = () => {
      if (current.current) dismiss();
    };
    addEventListener("pointerdown", down, { capture: true, passive: true });
    addEventListener("pointermove", move, { capture: true, passive: true });
    addEventListener("pointerup", up, { capture: true, passive: true });
    addEventListener("pointercancel", up, { capture: true, passive: true });
    addEventListener("click", click, { capture: true });
    addEventListener("contextmenu", menu, { capture: true });
    addEventListener("keydown", key, { capture: true });
    addEventListener("focusin", focus);
    addEventListener("focusout", blur);
    addEventListener("scroll", away, { capture: true, passive: true });
    addEventListener("resize", away, { passive: true });
    return () => {
      clearTimeout(press);
      removeEventListener("pointerdown", down, { capture: true });
      removeEventListener("pointermove", move, { capture: true });
      removeEventListener("pointerup", up, { capture: true });
      removeEventListener("pointercancel", up, { capture: true });
      removeEventListener("click", click, { capture: true });
      removeEventListener("contextmenu", menu, { capture: true });
      removeEventListener("keydown", key, { capture: true });
      removeEventListener("focusin", focus);
      removeEventListener("focusout", blur);
      removeEventListener("scroll", away, { capture: true });
      removeEventListener("resize", away);
    };
  }, [show, hide, dismiss]);

  if (!open) return null;
  return (
    <div
      ref={bubble}
      id={ID}
      className="touch-tip"
      role="tooltip"
      style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: "hidden" }}
    >
      {open.text}
    </div>
  );
}
