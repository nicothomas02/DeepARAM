import { sharedCompare } from "@/lib/shared-games";

// GET /api/games/compare → {games, min, champs: {championId: {n, dmg, taken, kp, d10} | {n}}}: each champion's typical
// line (25th, 50th, 75th percentile) across the shared games, for the desktop app's "How you compare" (sharers only
// see it; the numbers are pooled, never one game or player). Cached an hour: it moves only as games come in.
export async function GET() {
  try {
    return Response.json(await sharedCompare(), { headers: { "Cache-Control": "public, max-age=3600, s-maxage=3600" } });
  } catch {
    return Response.json({ games: 0, min: 0, champs: {} }, { headers: { "Cache-Control": "no-store" } });
  }
}
