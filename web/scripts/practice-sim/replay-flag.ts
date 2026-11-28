// Replays a flag saved by the practice game against this checkout's engine and data, to turn it into a test case.
//   npx vite-node --config vitest.config.ts scripts/practice-sim/replay-flag.ts <flag.json>
// Prints what the engine says now next to what it said when the flag was saved.
import { readFileSync } from "node:fs";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import { ENGINE_VERSION, itemId, keyIn, plan, rankAugments, rerollAdvice, type OverlayChamp } from "@/lib/engine/build-engine";

const flag = JSON.parse(readFileSync(process.argv[2], "utf8"));
const champs = ((await overlayGET().json()) as { champions: OverlayChamp[] }).champions;
const kinds = await kindsGET().json(), picks = await picksGET().json(), fit = await fitGET().json();
if (!flag.input) { console.log("Champion select flag:", JSON.stringify(flag.select), "note:", flag.note); process.exit(0); }
const champ = champs.find((c) => c.id.toLowerCase() === flag.champ.toLowerCase());
const out = plan({ champ, kinds, picks, fit, game: flag.input.game, taken: flag.input.taken, lucky: flag.input.lucky });
const ids = (l: { icon: string | null }[]) => l.map((x) => itemId(x.icon));
console.log(`flag: ${flag.kind} "${flag.note}" (engine ${flag.engine} then, ${ENGINE_VERSION} now)`);
console.log("path then", flag.out.path, "now", ids(out.path));
console.log("next then", flag.out.next, "now", ids(out.next));
console.log("tips then", JSON.stringify(flag.out.tips ?? null), "now", JSON.stringify(out.tips.filter((t) => t.kind !== "shop")));
console.log("swaps now", JSON.stringify(out.swaps.map((s) => [itemId(s.item.icon), s.replaces ? itemId(s.replaces.icon) : null, s.label])));
if (flag.screen) {
  const ck = keyIn(picks.champions, flag.champ)!;
  const ranked = rankAugments(picks, ck, flag.input.taken, { lucky: flag.input.lucky, seen: flag.seen, tier: flag.screen.tier });
  const offered = ranked.filter((a) => flag.screen.cards.some((c: { id: number }) => c.id === a.id));
  // champ turns on the offer weights (engine 1.4.26+); a variable, so older engines without the option still compile
  const opts = { seen: flag.seen, rerolled: flag.screen.cards.filter((c: { rerolled: boolean }) => c.rerolled).map((c: { id: number }) => c.id), champ: flag.champ };
  const rr = rerollAdvice(picks, ranked, offered, flag.input.taken, opts);
  console.log("offer then", JSON.stringify(flag.out.offer));
  console.log("offer now", JSON.stringify(offered.map((a) => ({ id: a.id, score: a.score, verdict: rr?.cards?.[a.id] ?? null }))), "best", rr?.best);
}
