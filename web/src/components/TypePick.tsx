"use client";

/* eslint-disable @next/next/no-img-element -- small local icons */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { foldName } from "@/lib/fold";

// A type-to-pick box for a long list (Nico 2026-12-25: the Augment items picker was one long dropdown), the React
// form of the Simulator's (simulator/viewer/team.js typePicker, #1478 and #1493): it shows the current pick, the
// list opens on focus, typing narrows it (exact names first, then names that start with the text, then names that
// hold it, in the page language or English, accents and punctuation ignored), the arrows move through it and Enter
// or a click picks. Escape, or leaving the box without a pick, puts the current name back.

export type TypePickOption = { id: string; name: string; en?: string; icon?: string };

/** 0 exact, 1 starts with, 2 contains, 3 no match: the best of the option's names. `want` is folded. */
export function rankOption(o: TypePickOption, want: string): number {
  let best = 3;
  for (const n of [o.name, o.en ?? ""]) {
    const f = foldName(n);
    if (!f) continue;
    best = Math.min(best, f === want ? 0 : f.startsWith(want) ? 1 : f.includes(want) ? 2 : 3);
  }
  return best;
}

/** The options a query shows, best first, in list order within each rank. */
export function matchOptions(list: TypePickOption[], q: string): TypePickOption[] {
  const want = foldName(q);
  if (!want) return list;
  return list
    .map((o, k) => ({ o, k, r: rankOption(o, want) }))
    .filter((m) => m.r < 3)
    .sort((a, b) => a.r - b.r || a.k - b.k)
    .map((m) => m.o);
}

export default function TypePick({
  options,
  value,
  onPick,
  label,
  placeholder,
  none,
  className,
}: {
  options: TypePickOption[];
  value: string;
  onPick: (id: string) => void;
  label: string;
  placeholder: string;
  /** The line shown when nothing matches. */
  none: string;
  className?: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const current = options.find((o) => o.id === value);
  const currentName = current?.name ?? "";
  // null: closed, showing the current name; a string: open, with what was typed ("" lists everything).
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const shown = query === null ? [] : matchOptions(options, query);

  const open = (q: string) => {
    setQuery(q);
    setActive(q && matchOptions(options, q).length ? 0 : -1);
  };
  const close = () => {
    setQuery(null);
    setActive(-1);
  };
  const choose = (o: TypePickOption) => {
    close();
    if (o.id !== value) onPick(o.id);
  };
  const move = (n: number) => setActive(n);
  // The active option scrolls into view once it is drawn: ArrowUp on a closed box opens the list on its last option,
  // which isn't there yet when the key is handled.
  useEffect(() => {
    if (query !== null && active >= 0) listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active, query]);
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    // Enter and the arrows belong to the input method (IME) while it is still composing a name.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const list = query === null ? options : shown;
      if (query === null) setQuery("");
      const n = list.length;
      if (n) move(e.key === "ArrowDown" ? (active < 0 ? 0 : (active + 1) % n) : active <= 0 ? n - 1 : active - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const o = query === null ? undefined : (shown[active] ?? (query ? shown[0] : undefined));
      if (o) choose(o);
      else close();
    } else if (e.key === "Escape") {
      if (query !== null) e.stopPropagation();
      close();
      requestAnimationFrame(() => input.current?.select());
    }
  };

  const expanded = query !== null;
  return (
    <span className={`type-pick${className ? ` ${className}` : ""}${current?.icon && !expanded ? " has-icon" : ""}`}>
      {current?.icon && !expanded && <img className="type-pick-icon" src={current.icon} alt="" width={20} height={20} />}
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={`${id}-list`}
        aria-activedescendant={expanded && active >= 0 && shown[active] ? `${id}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        title={currentName}
        value={query ?? currentName}
        onFocus={(e) => {
          e.currentTarget.select();
          open("");
        }}
        // A click on the box it already has the focus of (after Escape, or a pick) opens the list again.
        onClick={() => query === null && open("")}
        onChange={(e) => open(e.target.value)}
        onKeyDown={keys}
        onBlur={() => {
          if (query === null) return;
          // An exact name typed counts as picked; anything else puts the current pick back.
          const want = foldName(query);
          const exact = want ? options.find((o) => rankOption(o, want) === 0) : undefined;
          if (exact) choose(exact);
          else close();
        }}
      />
      <ul id={`${id}-list`} role="listbox" aria-label={label} ref={listRef} hidden={!expanded}>
        {shown.map((o, k) => (
          <li
            key={o.id}
            id={`${id}-${k}`}
            role="option"
            aria-selected={k === active}
            data-current={o.id === value || undefined}
            // pointerdown keeps the focus in the box, so the tap picks instead of closing the list first.
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => choose(o)}
          >
            {o.icon && <img src={o.icon} alt="" width={24} height={24} loading="lazy" />}
            {o.name}
          </li>
        ))}
        {expanded && !shown.length && <li className="none">{none}</li>}
      </ul>
    </span>
  );
}
