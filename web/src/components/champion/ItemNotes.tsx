"use client";

import TipButton from "@/components/TipButton";
import { SITUATIONS, type Situation } from "@/lib/situations";
import type { ItemNote } from "@/lib/champion-lists";

// The small icons in an All items tile's corner (Nico 2026-12-11, in place of the card's Situational items): an
// augment's own icon where that augment makes the item matter ("Take with X" and why), and a glyph for an enemy
// lineup the item answers. Each names its reason on hover, focus or tap.

// 16px glyphs, drawn in currentColor.
const GLYPH: Record<Situation, string> = {
  // a cross, struck through: less healing
  healing: "M6.5 2.5h3v4h4v3h-4v4h-3v-4h-4v-3h4zM2.5 13.5l11-11",
  shields: "M8 1.8l5 1.9v4.1c0 3.1-2.1 5.4-5 6.4-2.9-1-5-3.3-5-6.4V3.7zM4 12l8-8",
  // a chain link
  cc: "M6.2 9.8a2.8 2.8 0 0 1 0-4l1.6-1.6a2.8 2.8 0 0 1 4 4l-.8.8M9.8 6.2a2.8 2.8 0 0 1 0 4l-1.6 1.6a2.8 2.8 0 0 1-4-4l.8-.8",
  // a bolt
  burst: "M9 1.5L3.5 9H8l-1 5.5L12.5 7H8z",
  crit: "M8 1.5l1.5 4.5 4.5.5-3.5 3 1 4.5L8 11.5 4.5 14l1-4.5-3.5-3 4.5-.5z",
  tanks: "M3 13.5V7.5a5 5 0 0 1 10 0v6M3 9.5h10M8 9.5v4",
  mixed: "M8 1.8l5 1.9v4.1c0 3.1-2.1 5.4-5 6.4-2.9-1-5-3.3-5-6.4V3.7zM8 1.8v12.4",
  magic: "M8 1.5l1.6 4.9 4.9 1.6-4.9 1.6L8 14.5l-1.6-4.9L1.5 8l4.9-1.6z",
  // a blade
  physical: "M12.5 2.5l1 1-7 7-1-1zM5 9.5l1.5 1.5M3 13l2.5-2.5M2.5 10.5l3 3",
};

export default function ItemNotes({ notes, item }: { notes: ItemNote[]; item: { id: number; name: string } }) {
  if (!notes.length) return null;
  return (
    <span className="cp-tile-notes">
      {notes.map((n) =>
        "augment" in n ? (
          <TipButton key={`a${n.augment}`} className="cp-tile-note" parts={[{ augment: n.augment, en: n.name }, { t: n.why, v: n.v }]}>
            {/* eslint-disable-next-line @next/next/no-img-element -- self-hosted 18px augment icon */}
            <img className="round" src={`/icons/augments/${n.augment}.webp`} alt="" width={18} height={18} loading="lazy" />
          </TipButton>
        ) : (
          <TipButton key={n.situation} className="cp-tile-note cp-tile-note-sit" parts={[{ t: SITUATIONS[n.situation] }, { item: item.id, en: item.name }]}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d={GLYPH[n.situation]} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </TipButton>
        ),
      )}
    </span>
  );
}
