import { boughtForm, buildOrder, hasFollowing, type ItemRow } from "./card-score";

// The champion page's Full build card against the Full builds table under it (site review 2026-12-12: Ahri's card read
// +2.0 pts beside a table whose #1 read DeepScore 73 and +2.6 pts, with nothing saying why the two differ). Display
// only: the card's build is picked in lib/champion-page.ts and nothing here changes it. This finds the card's own row
// in the table and, for a row that scores above the card, the reasons the card's picking rules pass it over.

/** Why the card isn't a higher-scoring table row, in the order the hover lists them. */
export type CardGap = "estimated" | "few" | "core" | "must" | "slots";

const key = (items: number[], boots?: (id: number) => boolean) => items.map((i) => (boots?.(i) ? 0 : boughtForm(i))).sort((a, b) => a - b).join();

/** The card's six items: its core in buying order with its boots, then its later picks. */
export const cardItems = (card: ItemRow): number[] => [...buildOrder(card), ...(card.full ?? []).map((r) => r.items[0])];

/** The table row holding the card's items (an item and the form it turns into count as one), else -1. The card picks its
 *  boots on their own (lib/champion-page.ts bootsFor), so without an exact row, a row that differs only in its boots. */
export function cardRowIndex(card: ItemRow, rows: ItemRow[], isBoots?: (id: number) => boolean): number {
  const k = key(cardItems(card));
  const exact = rows.findIndex((r) => key(r.items) === k);
  if (exact >= 0 || !isBoots) return exact;
  const kb = key(cardItems(card), isBoots);
  return rows.findIndex((r) => key(r.items, isBoots) === kb);
}

/**
 * Why the card passes over `row`, for a row whose DeepScore is above the card's. The card picks its core first (the
 * best core by DeepScore with a following), then its later items from the best six-item build that holds the core and
 * has a following (lib/card-score.ts realFullPicks, must-have items first), one slot at a time. So a higher row is
 * passed over when it is estimated, has too few players to lead (hasFollowing), holds other core items, or misses an
 * item most of the champion's players finish while the card holds them all. A row none of these fit lost on the
 * slot-by-slot picks ("slots").
 */
export function cardGaps(row: ItemRow, card: ItemRow, rows: ItemRow[], must: number[], isBoots: (id: number) => boolean): CardGap[] {
  const holds = (items: number[], ids: number[]) => ids.every((i) => items.some((j) => boughtForm(j) === boughtForm(i)));
  const top = Math.max(0, ...rows.map((r) => r.pickRate));
  const out: CardGap[] = [];
  if (row.estimated || row.earlier || !Number.isFinite(row.winRate)) out.push("estimated");
  if (!hasFollowing(row, top)) out.push("few");
  if (!holds(row.items, card.items.filter((i) => !isBoots(i)))) out.push("core");
  if (must.length && holds(cardItems(card), must) && !holds(row.items, must)) out.push("must");
  return out.length ? out : ["slots"];
}

/** The hover's words for each reason (champions namespace). */
export const CARD_GAP_TEXT: Record<CardGap, string> = {
  estimated: "Estimated",
  few: "Few games",
  core: "Different core items",
  must: "Misses an item most players finish",
  slots: "Lost on the slot-by-slot item picks",
};
