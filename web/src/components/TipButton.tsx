"use client";

import type { ReactNode } from "react";
import { useNames, useT } from "@/components/I18n";

// A small focusable button whose reason shows on hover (title), focus or tap (globals.css .tip-btn), for icon-only
// markers and tiles (Nico 2026-12-05: "prefer icons, colour and interaction over plain text"; every marker has an
// aria-label and a title, can be reached by keyboard and works by tap). Each part is translated in the page's
// language: `t` in the champions namespace (or `ns`: common, destiny or pentakill), `item`/`augment`/`ability` ("Ahri.Q") as official names; parts join with " · ".
export type TipPart =
  | string
  | { t: string; ns?: string; v?: Record<string, string | number> }
  | { item: number; en: string }
  | { augment: number; en: string }
  | { ability: string; en: string };

// `goto`: a build tab key; a tap opens that tab (StyleTabs data-goto-build). `named`: the button's own text names it
// (the DeepBuild | Popular toggle), so the tip is its description (title) rather than its name. `note`: a line the
// desktop item card (HoverPreview) adds when the mouse rests on an icon inside, since that card covers the tip.
export default function TipButton({ parts, className, children, onClick, pressed, goto, named, note }: { parts: TipPart[]; className?: string; children: ReactNode; onClick?: () => void; pressed?: boolean; goto?: string; named?: boolean; note?: TipPart[] }) {
  const tr: Record<string, ReturnType<typeof useT>> = { champions: useT("champions"), common: useT("common"), destiny: useT("destiny"), pentakill: useT("pentakill") };
  const name = useNames();
  const join = (list: TipPart[]) => list
    .map((p) =>
      typeof p === "string"
        ? p
        : "t" in p
          ? (tr[p.ns ?? "champions"] ?? tr.champions)(p.t, p.v)
          : "item" in p
            ? name("items", p.item, p.en)
            : "ability" in p
              ? name("abilities", p.ability, p.en)
              : name("augments", p.augment, p.en),
    )
    .filter(Boolean)
    .join(" · ");
  const text = join(parts);
  return (
    <button
      type="button"
      className={className ? `tip-btn ${className}` : "tip-btn"}
      data-tip={text}
      title={text}
      aria-label={named ? undefined : text}
      aria-pressed={pressed}
      data-goto-build={goto}
      data-hover-note={note?.length ? join(note) : undefined}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

// The marker icons (16px, currentColor): recommended (a star), niche (a gem), same for every build (two linked rings),
// estimated (the wave EstMark uses), why (an i), simulator (a spark).
const PATH: Record<string, string> = {
  recommended: "M8 1.8l1.8 3.9 4.2.5-3.1 2.9.8 4.2L8 11.2l-3.7 2.1.8-4.2L2 6.2l4.2-.5z",
  niche: "M4.5 2.5h7l2.5 3.5L8 13.5 2 6zM2 6h12M6 2.5L5.2 6 8 13.5 10.8 6 10 2.5",
  same: "M6.2 9.8a2.8 2.8 0 0 1 0-4l1.6-1.6a2.8 2.8 0 0 1 4 4l-.8.8M9.8 6.2a2.8 2.8 0 0 1 0 4l-1.6 1.6a2.8 2.8 0 0 1-4-4l.8-.8",
  estimated: "M3 6.2c1.3-1.4 2.7-1.4 4 0s2.7 1.4 4 0M3 10.2c1.3-1.4 2.7-1.4 4 0s2.7 1.4 4 0",
  trap: "M8 2.2l6.3 11H1.7zM8 6.6v3.3M8 11.6v.1",
  why: "M8 7.2v4.6M8 4.4v.2M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8z",
  sim: "M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3M3.4 3.4l2.1 2.1M10.5 10.5l2.1 2.1M3.4 12.6l2.1-2.1M10.5 5.5l2.1-2.1",
};
const FILLED = new Set(["recommended"]);

export function MarkIcon({ kind }: { kind: keyof typeof PATH | string }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d={PATH[kind] ?? PATH.estimated} fill={FILLED.has(kind) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A marker: the icon in a small ring, its reason on hover, focus or tap. */
export function Mark({ kind, parts }: { kind: string; parts: TipPart[] }) {
  return (
    <TipButton className={`est-mark mark-${kind}`} parts={parts}>
      <MarkIcon kind={kind} />
    </TipButton>
  );
}
