"use client";

import { useT } from "@/components/I18n";

// "Estimated" as a small icon (Nico 2026-12-05: every Estimated label on the site becomes an icon with hover or tap).
// A focusable button, so a tap or Tab shows the same tip a mouse hover does (globals.css .est-mark); screen readers get
// "Estimated" and the reason. `tip` is the reason, already in the page's language or plain English as before.
export default function EstMark({ tip, ns = "common" }: { tip?: string; ns?: string }) {
  const t = useT(ns);
  const label = t("Estimated");
  const text = tip ? `${label}: ${tip}` : label;
  return (
    <button type="button" className="est-mark" data-tip={text} aria-label={text}>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path d="M3 6.2c1.3-1.4 2.7-1.4 4 0s2.7 1.4 4 0M3 10.2c1.3-1.4 2.7-1.4 4 0s2.7 1.4 4 0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </button>
  );
}
