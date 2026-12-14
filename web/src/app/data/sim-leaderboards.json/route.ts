import { simLeaderboardsPacked } from "@/lib/sim-leaderboards";

// The Simulator's Leaderboards tab: every champion's numbers and builds, packed (lib/sim-leaderboards-pack.ts).
// Loaded only when the tab opens, so the Simulator's first load doesn't carry them. Built once per deploy and served
// as a static file (scripts/static-data.mjs).
export const dynamic = "force-static";

export function GET() {
  return Response.json(simLeaderboardsPacked() ?? { patch: null, checks: null, items: [], augments: [], rows: [] });
}
