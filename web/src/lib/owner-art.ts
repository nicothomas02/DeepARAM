import "server-only";
import championIds from "@/data/champion-ids.json";
import { accountsDb } from "./account-session";
import { pickArt, type OwnerArt } from "./profile-art";

// The owner's profile picture and banner (lib/profile-art.ts) from the games saved to his account: games per
// champion, counted in the database. Kept for ten minutes per server instance; a new game moves it at most that late.
const ALIAS = Object.fromEntries(Object.entries(championIds as Record<string, number>).map(([a, id]) => [id, a]));
const TTL = 10 * 60_000;
let cached: { at: number; art: OwnerArt } | null = null;

export async function ownerArt(): Promise<OwnerArt | null> {
  if (cached && Date.now() - cached.at < TTL) return cached.art;
  try {
    const d = await accountsDb();
    if (!d) return null;
    const { results } = await d
      .prepare(
        `SELECT json_extract(p.value, '$.championId') AS c, count(*) AS n FROM account_games g, json_each(g.data, '$.participants') p
         WHERE g.account IN (SELECT id FROM accounts WHERE owner = 1) AND json_extract(p.value, '$.puuid') = 'me'
         GROUP BY c ORDER BY n DESC LIMIT 40`,
      )
      .all<{ c: number; n: number }>();
    const ranked = results.filter((r) => ALIAS[r.c]).map((r) => ({ alias: ALIAS[r.c], n: r.n }));
    if (!ranked.length) return null;
    cached = { at: Date.now(), art: pickArt(ranked) };
    return cached.art;
  } catch {
    return null;
  }
}
