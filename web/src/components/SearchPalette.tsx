"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useItemWords, useNames, useT, type NameKind } from "./I18n";
import { rankSearch } from "@/lib/search-rank";

/** `ref` names a champion, augment or item, so search shows and matches its name in the page's language too.
 * `alt` holds a champion's other names in every site language, already folded (lib/fold.ts). `words` holds an
 * item's English shop search words ("ninja tabi"); the page's language adds its own (useItemWords). */
export type SearchItem = { group: string; name: string; hint: string; href: string; icon?: string; ref?: [NameKind, string]; alt?: string[]; words?: string[] };


// Hints written from numbers on the server ("52.1% win", "3000 gold", "Page · Beta"), in the page's language.
function hintText(hint: string, t: (s: string, v?: Record<string, string | number>) => string) {
  const win = hint.match(/^([\d.]+%) win$/);
  if (win) return t("{wr} win", { wr: win[1] });
  const gold = hint.match(/^(\d+) gold$/);
  if (gold) return t("{n} gold", { n: gold[1] });
  return hint.split(" · ").map((h) => t(h)).join(" · ");
}

// Header search: ⌘K, Ctrl+K or / opens a palette that jumps to any page, champion, augment or item.
// Embedded tools pass those keys up too (Embed.tsx), so search opens from anywhere on the site.
// The page only carries the page links; champions and augments load from /data/search.json the first
// time search is hovered, focused or opened, which keeps every page's first load small.
/** Window event that opens the site search: detail is the query to start with. */
export const OPEN_SEARCH = "deeparam:open-search";

export default function SearchPalette({ pages }: { pages: SearchItem[] }) {
  const router = useRouter();
  const [items, setItems] = useState(pages);
  const [loaded, setLoaded] = useState<"no" | "loading" | "yes">("no");
  const load = useCallback(() => {
    if (loaded !== "no") return;
    setLoaded("loading");
    fetch("/data/search.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((all: SearchItem[]) => (setItems(all), setLoaded("yes")))
      .catch(() => setLoaded("no"));
  }, [loaded]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const t = useT();
  const names = useNames();
  // Each entry's name in the page's language (pages through the shared dictionary); English still matches.
  const local = useCallback(
    (i: SearchItem) =>
      i.ref ? names(i.ref[0], i.ref[1], i.name) : i.group === "Pages" ? t(i.name) : i.group === "Patches" ? t("Patch {patch}", { patch: i.href.split("/").pop() ?? "" }) : i.name,
    [names, t],
  );
  // An item's shop search words: English from the server, plus the page's language.
  const itemWords = useItemWords();
  const words = useCallback((i: SearchItem) => (i.ref?.[0] === "items" ? [...(i.words ?? []), ...itemWords(i.ref[1]).split(" ").filter(Boolean)] : []), [itemWords]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.filter((i) => i.group === "Pages").slice(0, 40);
    return rankSearch(items, q, local, words).slice(0, 40);
  }, [items, query, local, words]);

  const show = useCallback(() => {
    setQuery("");
    setSel(0);
    setOpen(true);
  }, []);

  const go = (i: number) => {
    const it = shown[i];
    if (!it) return;
    opener.current = null;
    setOpen(false);
    router.push(it.href);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement)?.tagName ?? "");
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
        setQuery("");
        setSel(0);
      } else if (e.key === "/" && !typing) {
        e.preventDefault();
        show();
      }
    };
    // Other parts of the page can open the search with a query (FeedbackBox does for short messages).
    const onOpen = (e: Event) => {
      setQuery(String((e as CustomEvent<string>).detail ?? ""));
      setSel(0);
      setOpen(true);
    };
    addEventListener("keydown", onKey);
    addEventListener(OPEN_SEARCH, onOpen);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener(OPEN_SEARCH, onOpen);
    };
  }, [show]);

  // Closing without picking a result gives the focus back to what had it (the search button, or the page for Ctrl K),
  // so keyboard and screen reader users keep their place instead of starting again from the top of the page.
  // (its own effect: the one below reruns when the search data finishes loading, by then with the box focused)
  useEffect(() => {
    if (!open) {
      const el = opener.current;
      opener.current = null;
      if (el?.isConnected) el.focus({ preventScroll: true });
      return;
    }
    const was = document.activeElement;
    opener.current = was instanceof HTMLElement && was !== document.body ? was : null;
  }, [open]);
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    load();
  }, [open, load]);

  // Closes on Escape wherever the focus is (a tap on a phone takes it out of the box), on Back or Forward, and on any
  // route change: the palette sits in the layout, so it stayed open over the next page (Nico 2026-12-11, phones).
  const path = usePathname();
  useEffect(() => {
    opener.current = null;
    setOpen(false);
  }, [path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onPop = () => setOpen(false);
    addEventListener("keydown", onKey);
    addEventListener("popstate", onPop);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("popstate", onPop);
    };
  }, [open]);

  const searchKey = useSearchKey();

  let group = "";
  return (
    <>
      <button type="button" className="search-btn" onClick={show} onPointerEnter={load} onFocus={load} title={t("Search champions, augments, items and pages")}>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="6.5" />
          <path d="m20 20-4-4" />
        </svg>
        <span className="search-label">{t("Search")}</span>
        <kbd>{searchKey}</kbd>
      </button>
      {/* On the page itself, not inside the header: the header's backdrop blur makes it the box a fixed child fills, so
          the backdrop covered only the header and a tap below it went to the page underneath (Nico 2026-12-11). */}
      {open &&
        createPortal(
          <div className="palette-bg" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
            <div className="palette" role="dialog" aria-label={t("Search")}>
              {/* Touch screens only (globals.css): a keyboard has Escape. */}
              <button type="button" className="palette-close" aria-label={t("Close")} onClick={() => setOpen(false)}>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
              <input
                ref={input}
                value={query}
                placeholder={t("Search a champion, augment, item or page")}
                aria-label={t("Search")}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSel(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setSel((s) => Math.min(s + 1, shown.length - 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setSel((s) => Math.max(s - 1, 0));
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    go(sel);
                  }
                }}
              />
              <ul>
                {shown.length === 0 && <li className="palette-group">{loaded === "yes" ? t("No matches") : t("Loading…")}</li>}
                {shown.map((it, i) => {
                  const head = it.group !== group ? (group = it.group) : null;
                  return (
                    <li key={`${it.group}-${it.name}`}>
                      {head && <p className="palette-group">{t(head)}</p>}
                      <button type="button" data-active={i === sel || undefined} onMouseEnter={() => setSel(i)} onClick={() => go(i)}>
                        {it.icon && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={it.icon} alt="" width={22} height={22} loading="lazy" />
                        )}
                        {local(it)}
                        <span>{hintText(it.hint, t)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** The search key as the keyboard labels it: ⌘K on a Mac, Ctrl K elsewhere (the Windows app showed ⌘K, NicoPC
 *  2026-12-04). Set after the first render, so the server's page and the browser's first render agree. */
export function useSearchKey() {
  const [mac, setMac] = useState(true);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)), []);
  return mac ? "⌘K" : "Ctrl K";
}
