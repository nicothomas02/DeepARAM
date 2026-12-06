"use client";

import { useEffect, useRef } from "react";

// Long reading pages on phones (Methodology, 2026-12-05 site sweep: about 1,500 words of plain text): each h2 becomes a
// tap-to-open heading over its section. The first section stays open; desktop keeps the whole page open. Put it as the
// first child of the article whose h2s it folds.
export default function ProseFold() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const article = ref.current?.parentElement;
    if (!article || !matchMedia("(max-width: 700px)").matches) return;
    const heads = [...article.querySelectorAll(":scope > h2")] as HTMLElement[];
    const cleanups: (() => void)[] = [];
    heads.forEach((h, i) => {
      const body: HTMLElement[] = [];
      for (let n = h.nextElementSibling; n && n.tagName !== "H2"; n = n.nextElementSibling) body.push(n as HTMLElement);
      const set = (open: boolean) => {
        h.setAttribute("aria-expanded", String(open));
        body.forEach((b) => (b.hidden = !open));
      };
      h.classList.add("fold-h");
      h.tabIndex = 0;
      h.setAttribute("role", "button");
      set(i === 0);
      const toggle = () => set(h.getAttribute("aria-expanded") !== "true");
      const key = (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggle();
        }
      };
      h.addEventListener("click", toggle);
      h.addEventListener("keydown", key);
      cleanups.push(() => {
        h.removeEventListener("click", toggle);
        h.removeEventListener("keydown", key);
        body.forEach((b) => (b.hidden = false));
        h.classList.remove("fold-h");
        h.removeAttribute("role");
        h.removeAttribute("aria-expanded");
        h.removeAttribute("tabindex");
      });
    });
    return () => cleanups.forEach((c) => c());
  }, []);
  return <span ref={ref} hidden />;
}
