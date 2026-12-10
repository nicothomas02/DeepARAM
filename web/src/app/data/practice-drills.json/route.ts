import { readRepoJson } from "@/lib/repo-data";

// The owner's desktop app's Practice Tool drills, shown between games: items whose stats the game's own stat sheet can
// settle, each with three level-18 readings to take and the sheet expected at each (stats only, no win rates).
// Built once per deploy from simulator/analysis/practice-drills.json (simulator/tools/practice_drills.py, refreshed
// by the weekly Simulator accuracy run).
export const dynamic = "force-static";

type Drills = { version: number; date: string; patch: string; level: number; tolerance: unknown; drills: unknown[] };

export function GET() {
  const d = readRepoJson<Drills>("simulator/analysis/practice-drills.json");
  return Response.json(
    d ? { version: d.version, date: d.date, patch: d.patch, level: d.level, tolerance: d.tolerance, drills: d.drills } : null,
  );
}
