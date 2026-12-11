// The desktop app's in-game overlay (apps/desktop): every champion's quick build from the champion page,
// with names and icons, keyed for lookup by the champion's alias. Built once per deploy.
// Only things a player can read before the game: no raw win rates; augments carry their DeepScore on the
// champion (Nico 2026-11-20). Shape is read by apps/desktop/ui/overlay.html.
import { livePatch } from "@/lib/highlights";
import { patchName } from "@/lib/patch-name";
import { quickBuilds } from "@/lib/quick-build";
import { destinyForOverlay } from "@/lib/weapon-of-destiny";
import { overlayChampion } from "@/lib/overlay-champion";
import { pentakill } from "@/lib/pentakill";

export const dynamic = "force-static";

export function GET() {
  // Pentakill's Empower picks as on the Pentakill tab (Nico 2026-12-11: the app ranks the Empower cards and says which
  // to take at level 18): ability slot and DeepScore, best first; level18 includes the ultimate.
  const empowers = new Map(
    pentakill().map((r) => [
      r.champion,
      {
        start: r.startOptions.map((o) => ({ slot: o.slot, score: o.score })),
        level18: r.level18Options.map((o) => ({ slot: o.slot, score: o.score })),
      },
    ]),
  );
  const champions = quickBuilds().map((q) => {
    const e = empowers.get(q.id);
    return { ...overlayChampion(q, destinyForOverlay(q.id)), ...(e ? { pentakill: e } : {}) };
  });
  return Response.json({ patch: patchName(livePatch()) || null, champions });
}
