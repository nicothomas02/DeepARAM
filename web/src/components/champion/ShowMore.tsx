"use client";

import { useRef } from "react";
import { useT } from "@/components/I18n";
import { KEPT, useKept } from "@/lib/kept";

// A ranked list that shows its first `limit` rows (all of them when `limit` is null) and hides the rest
// behind a "Show all" button. Simple view (Settings > Page detail) cuts every list at 5 rows. Icon grids (the
// augment page's champion pool) pass their own `className` and give only the first icons as children, the rest
// in `rest`, so the hidden icons aren't fetched until the list is opened.

const SIMPLE_LIMIT = 5;

export default function ShowMore({
  total,
  limit = 8,
  children,
  rest,
  className = "cp-rows",
}: {
  total: number;
  limit?: 5 | 8 | 10 | null;
  children: React.ReactNode;
  /** Rows the page doesn't render itself, mounted only once the list is opened (LazyLists.tsx). */
  rest?: React.ReactNode;
  /** The wrapper's class: the ranked rows' "cp-rows" unless the list is laid out another way. */
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useKept(false, box);
  const t = useT("champions");
  const max = limit ?? Infinity;
  const cls = [className];
  if (!open && total > max) cls.push(`cp-cut-${limit}`);
  if (!open && total > SIMPLE_LIMIT) cls.push("cp-cut-simple");
  return (
    <>
      <div className={cls.join(" ")} ref={box} {...KEPT}>
        {children}
        {open && rest}
      </div>
      {total > SIMPLE_LIMIT && (
        <button
          type="button"
          // Only Simple view cuts this list: Detailed view has nothing to open.
          className={total > max ? "cp-more" : "cp-more cp-more-simple"}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? t("Show fewer") : t("Show all {n}", { n: total })}
        </button>
      )}
    </>
  );
}
