// How a sortable table orders its rows (components/DataTable.tsx). Rows that tie on the chosen column are ordered by
// the table's other number columns, left to right (Nico 2026-12-07: "a tiebreaker that starts from left column to
// right, like DeepScore then games"). Name columns don't break ties: two champions with the same win rate should
// fall back to their DeepScore and games, not the alphabet. Rows still tied keep the order they came in.

export type SortRow = Record<string, string | number | null | undefined>;

/** Missing values (a champion new this patch has no change) stay at the bottom either way. Returns null when both
 *  values are present, for the caller to compare. */
function missing(x: unknown, y: unknown): number | null {
  const nx = x === null || x === undefined;
  const ny = y === null || y === undefined;
  if (nx) return ny ? 0 : 1;
  if (ny) return -1;
  return null;
}

/** Order two rows by `key` (desc: biggest first), then by each of `ties` in turn. A tiebreak column is read the
 *  same way round as the chosen one: biggest first while the chosen column shows its best first (numbers biggest
 *  first, names A to Z), smallest first once it's flipped. */
export function compareRows(a: SortRow, b: SortRow, key: string, desc: boolean, ties: string[] = [], natural = true): number {
  const x = a[key];
  const y = b[key];
  const m = missing(x, y);
  if (m !== null) return m;
  const dir = desc ? -1 : 1;
  let c = typeof x === "number" && typeof y === "number" ? (x - y) * dir : String(x).localeCompare(String(y)) * dir;
  if (c) return c;
  const tieDir = natural ? -1 : 1;
  for (const k of ties) {
    if (k === key) continue;
    const u = a[k];
    const v = b[k];
    const mm = missing(u, v);
    if (mm) return mm;
    if (mm === 0) continue;
    if (typeof u === "number" && typeof v === "number") c = (u - v) * tieDir;
    else c = 0;
    if (c) return c;
  }
  return 0;
}
