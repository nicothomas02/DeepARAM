// The desktop app's in-game overlay (apps/desktop): every champion's quick build from the champion page,
// with names and icons, keyed for lookup by the champion's alias. Built once per deploy.
// Only things a player can read before the game: no raw win rates; augments carry their DeepScore on the
// champion (Nico 2026-11-20). Shape is read by apps/desktop/ui/overlay.html.
import { livePatch } from "@/lib/highlights";
import { patchName } from "@/lib/patch-name";
import { quickBuilds } from "@/lib/quick-build";
import { destinyByChampion } from "@/lib/weapon-of-destiny";

export const dynamic = "force-static";

export function GET() {
  const destiny = new Map(destinyByChampion().map((r) => [r.champion, { name: r.item.name, icon: r.item.icon || null }]));
  const champions = quickBuilds().map(({ id, name, skills, ranks, spells, spellWhy, start, items, rest, full, later, laterSlots, situational, rush, swaps, augments, builds, archmage, augmentSkills, augmentStarts, richStarts, typeShare, styleShare, critShare, bought }) => ({
    id,
    name,
    icon: `/icons/champions/${id}.webp`,
    skills,
    // Q, W, E, R max ranks when not 5/5/5/3 (Udyr's R ranks like a basic ability): the level-up reminder's caps.
    ...(ranks ? { ranks } : {}),
    spells,
    // A rare leading spell pair's reason (Nico 2026-11-25), hover only in the app; null for most champions.
    ...(spellWhy ? { spellWhy } : {}),
    start,
    items,
    rest,
    // The card's top six-item path after the core: best 4th, 5th and 6th by DeepScore (site parity).
    full,
    // The usual single items after the core, best first, with their DeepScore (site parity).
    later,
    laterSlots,
    situational,
    rush,
    swaps,
    augments,
    // Build styles (crit and AP Ashe), best DeepScore first; the overlay switches between them.
    builds,
    // AP Ashe with Archmage: the haste route the engine follows once Archmage is taken (lib/archmage-route.ts).
    ...(archmage ? { archmage } : {}),
    // Skill orders that change once an augment is taken (lib/augment-skills.ts).
    ...(augmentSkills ? { augmentSkills } : {}),
    // The start once an augment is taken first (Upgrade Stormsurge: Hextech Alternator), estimated.
    ...(augmentStarts ? { augmentStarts } : {}),
    // Starts above the starting gold, best first, with their cost (Debonair headliner, Upgrade augments' gold).
    ...(richStarts ? { richStarts } : {}),
    // How the champion's typed legendary buys split between AP and AD: the build switch only goes to a type they build.
    ...(typeShare ? { typeShare } : {}),
    // The same per build style (crit, onhit, lethality, ap, fighter): the switch only goes to a style they build.
    ...(styleShare ? { styleShare } : {}),
    // Of all its legendary buys, the share that are crit items: an augment's crit item needs the champion to build crit.
    ...(critShare !== undefined ? { critShare } : {}),
    // The champion's own legendaries with 1,000+ games, most bought first: a build switch re-plans from these only.
    ...(bought?.length ? { bought } : {}),
    // The champion's best Weapon of Destiny item (real games): the build engine makes it the first legendary once
    // Weapon of Destiny is taken.
    destiny: destiny.get(id) ?? null,
  }));
  return Response.json({ patch: patchName(livePatch()) || null, champions });
}
