"use client";

import { useT } from "./I18n";
import { patchName } from "@/lib/patch-name";

/** The "Only" button beside a patch's box in the patch menus (Tier List, champion pages): shows that patch alone, where
 *  ticking the box adds it to the ones already picked. */
export default function PatchOnly({ patch, onPick }: { patch: string; onPick: () => void }) {
  const t = useT();
  return (
    <button type="button" className="patch-only" aria-label={t("Only patch {patch}", { patch: patchName(patch) })} onClick={onPick}>
      {t("Only")}
    </button>
  );
}
