// The desktop app's in-game overlay (apps/desktop): every champion's quick build from the champion page,
// with names and icons, keyed for lookup by the champion's alias. Built once per deploy.
// Only things a player can read before the game: no raw win rates; augments carry their DeepScore on the
// champion (Nico 2026-11-20). Shape is read by apps/desktop/ui/overlay.html.
import { livePatch } from "@/lib/highlights";
import { patchName } from "@/lib/patch-name";
import { quickBuilds } from "@/lib/quick-build";
import { destinyByChampion } from "@/lib/weapon-of-destiny";
import { overlayChampion } from "@/lib/overlay-champion";

export const dynamic = "force-static";

export function GET() {
  const destiny = new Map(destinyByChampion().map((r) => [r.champion, { name: r.item.name, icon: r.item.icon || null }]));
  const champions = quickBuilds().map((q) => overlayChampion(q, destiny.get(q.id) ?? null));
  return Response.json({ patch: patchName(livePatch()) || null, champions });
}
