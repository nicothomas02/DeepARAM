import { buildStyles, pathStyle, tabPath } from "./champion-page";
import type { ItemRow } from "./card-score";

// What a champion page's lower sections show for a build tab other than the default (components/champion/FollowBuild.tsx;
// Nico 2026-12-24: "changing champ build on page should change rest of page ... AP Zeri still shows regular items"). The
// lists are the champion's (every player), so a tab keeps the rows its style's players build; with none it says so
// rather than fall back to the default build's rows. Generic: by the items' own roles, no champion is named.

type Roles = (id: number) => string[];

/** An upgraded item (Mayhem's own ids, 126697) reads as its base item where it has no roles of its own. */
const rolesWithBase = (rolesOf: Roles) => (id: number) => (rolesOf(id).length ? rolesOf(id) : rolesOf(id % 10000));

/** Six-item or core rows whose items read as `style` (pathStyle over the whole path, boots left out; on a tie the
 *  tab's own style wins, as the tabs' names do). */
export function rowsOfStyle<T extends { items: number[]; full?: { items: number[] }[] }>(rows: T[], style: string | null | undefined, rolesOf: Roles): T[] {
  if (!style) return [];
  // tabPath reads only the items and the later picks' first items
  return rows.filter((r) => pathStyle(tabPath(r as Pick<ItemRow, "items" | "full">), rolesOf, style) === style);
}

/** Does a single item count toward `style` (its build styles: damage styles, tank, enchanter)? */
export function itemFitsStyle(id: number, style: string | null | undefined, rolesOf: Roles): boolean {
  return !!style && buildStyles(rolesWithBase(rolesOf)(id)).includes(style);
}

/** A build's starter rows: the champion's starter rows holding the build's own start (its items in any order) with
 *  games behind them. An estimated start (no row, or a row with no picks) has no numbers of its own to list (the card
 *  shows it), so the list then has none. */
export function startsOfBuild<T extends Pick<ItemRow, "items" | "pickRate">>(starting: T[], start: Pick<ItemRow, "items"> | null | undefined): T[] {
  if (!start?.items.length) return [];
  const key = (r: Pick<ItemRow, "items">) => [...r.items].sort((a, b) => a - b).join();
  return starting.filter((r) => key(r) === key(start) && r.pickRate > 0);
}
