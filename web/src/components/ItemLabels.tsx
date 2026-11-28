"use client";

import { Fragment, useCallback, type ReactNode } from "react";
import en from "@/data/item-labels.json";
import { useLangFile } from "./I18n";

// The Mayhem shop's own short label for what an item is for ("Anti-Healing", "Survive Burst") and its keyword
// definitions (Wounds, Tenacity, Stasis...), in the page's language (scripts/fetch_item_keywords.py; Nico 2026-11-28).

type Labels = { labels: Record<string, string>; terms: [string, string][] };
const EN = en as unknown as Labels;

/** Mayhem copies (223031) share the base item's label (3031). */
const baseId = (id: number | string) => {
  const n = Number(id);
  return String(n >= 220000 && n < 230000 ? n - 220000 : n);
};

/** The item's shop label in the page's language, or "" when the shop gives it none. */
export function useItemLabel() {
  const d = useLangFile<Labels>("item-labels");
  return useCallback((id: number | string) => d?.labels[baseId(id)] ?? EN.labels[baseId(id)] ?? "", [d]);
}

/** The item's shop label as a small tag, or nothing. */
export function ItemLabel({ id }: { id: number | string }) {
  const label = useItemLabel()(id);
  return label ? <span className="item-label">{label}</span> : null;
}

// Scripts written without spaces between words: a keyword there can't be matched on word edges.
const NO_SPACES = /[぀-ヿ㐀-鿿가-힯฀-๿]/;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Splits `text` so the first use of each keyword becomes a tag that shows its definition on hover or tap. */
export function withTerms(text: string, terms: [string, string][], seen: Set<string>): ReactNode[] {
  const open = terms.filter(([t]) => !seen.has(t));
  if (!open.length) return [text];
  const alt = open.map(([t]) => escape(t)).sort((a, b) => b.length - a.length).join("|");
  const re = NO_SPACES.test(text) ? new RegExp(`(${alt})`, "g") : new RegExp(`(?<![\\p{L}\\p{N}])(${alt})(?![\\p{L}\\p{N}])`, "giu");
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const def = open.find(([t]) => t.toLowerCase() === m[1].toLowerCase());
    if (!def || seen.has(def[0])) continue;
    seen.add(def[0]);
    out.push(text.slice(last, m.index));
    const why = `${def[0]}: ${def[1]}`;
    out.push(
      <button key={`${def[0]}-${m.index}`} type="button" className="item-term" data-tip={why} aria-description={why}>
        {m[1]}
      </button>,
    );
    last = m.index! + m[1].length;
  }
  out.push(text.slice(last));
  return out;
}

/** The page language's keyword definitions. */
export function useItemTerms(): [string, string][] {
  const d = useLangFile<Labels>("item-labels");
  return d?.terms ?? EN.terms;
}

/** An item description (one paragraph per line, §Name§ in bold) with its keywords explained on hover or tap. */
export function ItemDescriptionText({ text }: { text: string }) {
  const terms = useItemTerms();
  const seen = new Set<string>();
  return (
    <div className="official-desc">
      {text.split("\n").map((line, i) => {
        const m = line.match(/^§([^§]+)§\s*(.*)$/);
        const body = withTerms(m ? m[2] : line, terms, seen);
        return (
          <p key={i}>
            {m && <b>{m[1]}</b>} {body.map((n, j) => <Fragment key={j}>{n}</Fragment>)}
          </p>
        );
      })}
    </div>
  );
}

/** An item's official description in the page's language (as components/I18n.tsx Description), with keyword hovers.
 *  `children` is the English text. */
export function ItemDescription({ id, children }: { id: number | string; children: string }) {
  const d = useLangFile<{ items?: Record<string, string> }>("descriptions");
  return <ItemDescriptionText text={d?.items?.[String(id)] || children} />;
}
