import "server-only";
import augmentNames from "@/data/augment-names.json";
import { myths } from "./checks";
import { BLOCKED_BY_ITEM, REQUIRES } from "./engine/build-engine";
import { itemPages } from "./item-pages";
import { augmentRounds } from "./augment-timing";
import { offeredRounds } from "./roll-odds";

// "Good to know" on the augment page (Nico 2026-12-21, idea 5 of his VOD notes: the pool and roll odds with the
// interaction "gotchas" as questions and answers). One place for what the site already knows about when and whether
// an augment can show up, and what players claim about it:
//   - the picks it shows up at, from real picks by round (lib/roll-odds.ts offeredRounds), when that isn't all four;
//   - augments it needs first (the engine's REQUIRES, wiki-checked: Flashbang needs Flashy);
//   - items that stop it being offered (the engine's BLOCKED_BY_ITEM: Draw Your Sword after Runaan's Hurricane);
//   - player claims about it tested in the Kitchen's Myth or Real? (data/checks/myths.json), with the verdict only:
//     the points stay off the public page (augment win rates, lib/augment-policy.ts).
// Every answer is plain text with values; the page translates the templates.

export type Gotcha =
  | { kind: "rounds"; rounds: number[]; share: number }
  | { kind: "requires"; names: string[] }
  | { kind: "blocked"; items: { name: string; href: string | null }[] }
  | { kind: "myth"; claim: string; verdict: "real" | "small" | "myth" | "unclear" };

const NAMES = augmentNames as Record<string, string>;

export function augmentGotchas(id: number): Gotcha[] {
  const out: Gotcha[] = [];
  const rounds = offeredRounds(id);
  const rows = augmentRounds(id);
  const tot = rows.reduce((s, r) => s + r[1], 0);
  if (tot && rounds.length < 4) {
    const share = rows.filter((r) => rounds.includes(r[0])).reduce((s, r) => s + r[1], 0) / tot;
    out.push({ kind: "rounds", rounds, share });
  }
  const req = REQUIRES[id];
  if (req?.length) out.push({ kind: "requires", names: req.map((x) => NAMES[String(x)] ?? String(x)) });
  const blocked = BLOCKED_BY_ITEM[id];
  if (blocked?.length) {
    const pages = new Map(itemPages().map((p) => [p.id, p]));
    out.push({
      kind: "blocked",
      items: blocked.map((x) => {
        const p = pages.get(x);
        return { name: p?.name ?? String(x), href: p ? `/items/${p.slug}` : null };
      }),
    });
  }
  for (const m of myths(false))
    if (m.augments.some((a) => a.id === String(id))) out.push({ kind: "myth", claim: m.claim, verdict: m.verdict as "real" | "small" | "myth" | "unclear" });
  return out;
}
