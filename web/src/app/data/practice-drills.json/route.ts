import { readRepoJson } from "@/lib/repo-data";

// The owner's desktop app's Practice Tool sessions, shown between games: one per champion, each a list of level-18
// readings to take (the champion alone, with its usual items, then each item to check in turn) and the stat sheet
// expected at each (stats only, no win rates). Built once per deploy from simulator/analysis/practice-drills.json
// (simulator/tools/practice_drills.py, refreshed by the weekly Simulator accuracy run).
export const dynamic = "force-static";

type Drills = { version: number; date: string; patch: string; level: number; tolerance: unknown; sessions: unknown[] };

export function GET() {
  const d = readRepoJson<Drills>("simulator/analysis/practice-drills.json");
  return Response.json(
    d
      ? { version: d.version, date: d.date, patch: d.patch, level: d.level, tolerance: d.tolerance, sessions: d.sessions }
      : null,
  );
}
