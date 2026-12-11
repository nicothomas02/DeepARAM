"use client";

import { useState, type ReactNode } from "react";
import { useT } from "@/components/I18n";
import ChoiceToggle from "@/components/champion/ChoiceToggle";

const SLOT_NAMES = ["1st item", "2nd item", "3rd item", "4th item", "5th item", "6th item"];

// The Full build's slot picker (Nico 2026-12-11: "display items by order picked ... integrate with existing item
// display"): All shows the path as before; a slot number lists the items players buy in that slot, with the same
// DeepScore | Most popular switch as the Special augment choices. Every slot's lists are rendered on the server
// (lib/slot-options.ts); this only picks which one shows.
// All items (Nico 2026-12-11) uses the same picker: `all` is what All shows (every item by tier), a slot the items
// players buy there, ranked against each other.
// `allBar`: a control for the All view, beside the slot buttons while All is open (All items' No augments | Any augments).
export default function SlotPicker({ slots, all, allBar }: { slots: { slot: number; deep: ReactNode; popular: ReactNode; mark?: ReactNode }[]; all?: ReactNode; allBar?: ReactNode }) {
  const [on, setOn] = useState(0);
  const t = useT("items");
  const tc = useT("champions");
  if (!slots.length)
    return all ? (
      <div className="cp-slot-picker">
        {allBar && <div className="cp-slot-bar">{allBar}</div>}
        {all}
      </div>
    ) : null;
  const open = slots.find((s) => s.slot === on);
  return (
    <div className="cp-slot-picker">
      <div className="cp-slot-bar">
        <div className="cp-seg cp-slot-seg" role="group" aria-label={tc("Item options by slot")}>
          <button type="button" aria-pressed={on === 0} onClick={() => setOn(0)}>
            {tc("All")}
          </button>
          {slots.map((s) => (
            <button key={s.slot} type="button" aria-pressed={on === s.slot} aria-label={t(SLOT_NAMES[s.slot - 1])} title={t(SLOT_NAMES[s.slot - 1])} onClick={() => setOn(on === s.slot ? 0 : s.slot)}>
              {s.slot}
            </button>
          ))}
        </div>
        {!open && allBar}
      </div>
      {!open && all}
      {open && (
        <div className="cp-slot-open" key={open.slot}>
          <h5>
            {t(SLOT_NAMES[open.slot - 1])}
            {open.mark}
          </h5>
          <ChoiceToggle deep={open.deep} popular={open.popular} />
        </div>
      )}
    </div>
  );
}
