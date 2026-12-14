import "server-only";
import { d1 } from "./env";
import { dayOf, tally } from "./funnel";

// Daily visit totals for the owner's funnel (lib/funnel.ts), in the ERRORS database next to browser error reports:
// one row per (day, kind, page pattern, referrer kind), counts added with an upsert, so a beacon writes a few small
// rows and nothing about the visitor. New sharers per day come from the shared games database (first day a sharer's
// games arrived).

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS hits (day TEXT NOT NULL, kind TEXT NOT NULL, route TEXT NOT NULL, ref TEXT NOT NULL,
    n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, kind, route, ref)) WITHOUT ROWID`,
];

let ready: Promise<void> | null = null;
function hitsDb() {
  const d = d1("ERRORS");
  if (!d) return null;
  ready ??= d.batch(SCHEMA.map((s) => d.prepare(s).bind())).then(
    () => undefined,
    () => {
      ready = null;
    },
  );
  return ready.then(() => d);
}

/** Adds one beacon's hits to today's totals. Returns how many rows it touched. */
export async function recordHits(body: unknown, now = new Date()): Promise<number> {
  const rows = [...tally(body).values()];
  if (!rows.length) return 0;
  const d = await hitsDb();
  if (!d) return 0;
  const day = dayOf(now);
  await d.batch(
    rows.map((r) =>
      d
        .prepare("INSERT INTO hits (day, kind, route, ref, n) VALUES (?, ?, ?, ?, ?) ON CONFLICT (day, kind, route, ref) DO UPDATE SET n = n + excluded.n")
        .bind(day, r.kind, r.route, r.ref, r.n),
    ),
  );
  return rows.length;
}

export type HitRow = { day: string; kind: string; route: string; ref: string; n: number };

/** The owner page's numbers: every hits row since `since`, and new sharers per day (all history). */
export async function funnelData(since: string): Promise<{ hits: HitRow[]; sharers: { day: string; n: number }[] }> {
  const d = await hitsDb();
  const hits = d ? ((await d.prepare("SELECT day, kind, route, ref, n FROM hits WHERE day >= ?").bind(since).all<HitRow>().catch(() => null))?.results ?? []) : [];
  const g = d1("GAMES");
  const sharers = g
    ? ((
        await g
          .prepare(
            "SELECT day, count(*) AS n FROM (SELECT s.sharer, min(date(g.shared_at)) AS day FROM sharers s JOIN games g ON g.game_key = s.game_key GROUP BY s.sharer) GROUP BY day",
          )
          .bind()
          .all<{ day: string; n: number }>()
          .catch(() => null)
      )?.results ?? [])
    : [];
  return { hits, sharers };
}
