"use client";

import { useEffect, useRef } from "react";

// Methodology > Research on phones (round 3 sweep, 2026-12-07: every study fully open made the tab 15,000 px): each
// study folds to its title and its result cut to two lines; a tap on the title opens the rest. A study the address
// points at (#id) opens. Desktop keeps every study open. Put it as the first child of the section holding the studies.
export default function StudyFold() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const section = ref.current?.parentElement;
    if (!section || !matchMedia("(max-width: 700px)").matches) return;
    const studies = [...section.querySelectorAll(":scope > .research-study")] as HTMLElement[];
    const cleanups: (() => void)[] = [];
    // Each folded study and its open/close function; a #link opens the study whose id equals it (compared, never
    // used as a key to look a function up).
    const folds: { id: string; set: (open: boolean) => void }[] = [];
    for (const study of studies) {
      const head = study.querySelector(":scope > h3") as HTMLElement | null;
      if (!head) continue;
      // The line kept while folded: the study's result, else (the track record) its first paragraph.
      const line = (study.querySelector(":scope > .research-r") ?? study.querySelector(":scope > p")) as HTMLElement | null;
      const rest = [...study.children].filter((c) => c !== head && c !== line) as HTMLElement[];
      const set = (open: boolean) => {
        head.setAttribute("aria-expanded", String(open));
        rest.forEach((c) => (c.hidden = !open));
        line?.classList.toggle("research-line", !open);
      };
      head.classList.add("fold-h");
      head.tabIndex = 0;
      head.setAttribute("role", "button");
      set(false);
      if (study.id) folds.push({ id: study.id, set });
      const toggle = () => set(head.getAttribute("aria-expanded") !== "true");
      const key = (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggle();
        }
      };
      head.addEventListener("click", toggle);
      head.addEventListener("keydown", key);
      cleanups.push(() => {
        head.removeEventListener("click", toggle);
        head.removeEventListener("keydown", key);
        rest.forEach((c) => (c.hidden = false));
        line?.classList.remove("research-line");
        head.classList.remove("fold-h");
        head.removeAttribute("role");
        head.removeAttribute("aria-expanded");
        head.removeAttribute("tabindex");
      });
    }
    const openHash = () => {
      let id = "";
      try {
        id = decodeURIComponent(location.hash.slice(1));
      } catch {
        return;
      }
      const fold = folds.find((f) => f.id === id);
      if (!fold) return;
      fold.set(true);
      document.getElementById(fold.id)?.scrollIntoView();
    };
    openHash();
    window.addEventListener("hashchange", openHash);
    return () => {
      window.removeEventListener("hashchange", openHash);
      cleanups.forEach((c) => c());
    };
  }, []);
  return <span ref={ref} hidden />;
}
