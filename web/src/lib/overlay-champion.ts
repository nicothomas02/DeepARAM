// One champion's entry of the overlay feed (app/data/overlay.json): the quick build the apps' build engine plans
// from. The champion page's crit picker plans from the same entry (app/data/champion-build).
import type { Named, OverlayChamp } from "@/lib/engine/build-engine";
import type { QuickBuild } from "@/lib/quick-build";
import { critSellOrder } from "@/lib/crit-sell";
import { pentakillForOverlay } from "@/lib/pentakill";

export function overlayChampion(
  { id, name, skills, skillSplit, ranks, spells, spellWhy, start, items, rest, full, later, laterSlots, situational, rush, swaps, augments, builds, archmage, augmentSkills, augmentStarts, richStarts, startByFirst, startOptions, rareStart, typeShare, styleShare, critShare, bought, itemScores, rareItems, coreScores, lateItems, lateSlots }: QuickBuild,
  { destiny, destinyReal, destinySim, destinyOptions, destinyLift }: { destiny: Named | null; destinyReal?: number; destinySim?: OverlayChamp["destinySim"]; destinyOptions?: { item: Named; score: number; games: number; patch?: string }[]; destinyLift?: Record<string, number> },
) {
  return {
    id,
    name,
    icon: `/icons/champions/${id}.webp`,
    skills,
    // Points in one ability before the max order (Katarina and Kayn: Q to 3 first; engine rule skillSplits).
    ...(skillSplit ? { skillSplit } : {}),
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
    // The start when the app opens the build with another of its items (Jinx's Yun Tal: B. F. Sword). Display only.
    ...(startByFirst ? { startByFirst } : {}),
    // Its other starts with their DeepScore: the app lists them under the Start box (Nico 2026-12-24). Display only: the
    // build engine doesn't read it.
    ...(startOptions ? { startOptions } : {}),
    ...(rareStart ? { rareStart } : {}),
    // How the champion's typed legendary buys split between AP and AD: the build switch only goes to a type they build.
    ...(typeShare ? { typeShare } : {}),
    // The same per build style (crit, onhit, lethality, ap, fighter): the switch only goes to a style they build.
    ...(styleShare ? { styleShare } : {}),
    // Of all its legendary buys, the share that are crit items: an augment's crit item needs the champion to build crit.
    ...(critShare !== undefined ? { critShare } : {}),
    // Past 100% crit, the champion's crit items in the order to sell them, first to last (Nico 2026-12-04): the apps
    // mark the ones you own. Display only: the build engine doesn't read it.
    ...(critSellOrder(id).length ? { critSell: critSellOrder(id) } : {}),
    // The champion's own legendaries with 1,000+ games, most bought first: a build switch re-plans from these only.
    ...(bought?.length ? { bought } : {}),
    // Each item's DeepScore on this champion, by id: the apps' ranked next-item list shows it (Nico 2026-12-07).
    ...(itemScores && Object.keys(itemScores).length ? { itemScores } : {}),
    // Its items under 2% of games: the ranked list holds them to its usual items' median unless the game gives a reason (2026-12-11).
    ...(rareItems?.length ? { rareItems } : {}),
    // Its 3-item cores with their DeepScore: the ranked list scores a 2nd or 3rd item by them (Nico 2026-12-10).
    ...(coreScores?.length ? { coreScores } : {}),
    // Items its players buy after the core: the ranked list holds them to its usual items' median at a core slot unless the game gives a reason (2026-12-13).
    ...(lateItems?.length ? { lateItems } : {}),
    // Their median buy slots: past the core, an item leads a slot before its usual one only with a reason (2026-12-13).
    ...(lateSlots && Object.keys(lateSlots).length ? { lateSlots } : {}),
    // The champion's Weapon of Destiny item vs usual enemies (simulator; real games where it has none): the build
    // engine makes it the first legendary once Weapon of Destiny is taken.
    destiny,
    // Its item id when that pick is the holders' own best with enough real games (engine destinySwitch).
    ...(destinyReal ? { destinyReal } : {}),
    // The options it weighs against the game's enemy team (engine destinyFor, lib/weapon-of-destiny.ts).
    ...(destinySim ? { destinySim } : {}),
    // No simulator options: the players' own Weapons with their DeepScore, the pick first (the apps' list only).
    ...(destinyOptions?.length ? { destinyOptions } : {}),
    // Each Weapon's real lift as this champion's Weapon, in points (Weapon of Destiny's offer score: destinyBound).
    ...(destinyLift ? { destinyLift } : {}),
    // Pentakill's Empower picks (lib/pentakill.ts): the app ranks the Empower cards and flags the level 18 pick.
    ...(pentakillForOverlay(id) ? { pentakill: pentakillForOverlay(id)! } : {}),
  };
}
