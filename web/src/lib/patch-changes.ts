import "server-only";
import { readdirSync } from "node:fs";
import championNames from "@/data/champion-names.json";
import { readRepoJson, repoHas, repoPath } from "./repo-data";

/** Which champions a patch buffed or nerfed, per patch (client version, "16.24"), for the patch-day marks. Only the
 *  direction is used, never a forecast's numbers (Nico 2026-11-27 chose marks only).
 *
 *  Source, in order:
 *  1. The patch's ARAM: Mayhem notes (data/official/patch_notes.json, added on patch day): the champion modifiers
 *     (damage dealt and taken, healing, shielding, tenacity, ability haste, attack speed), direction from the numbers.
 *     These are what move Mayhem win rates (research/patch-notes-decay-2026-11-27.md: 3.4 pts between patches vs 1.0
 *     for untouched champions). They are set by Riot's servers, not the client files, so the test server never shows
 *     them (26.23: none of its 10 modifier changes were on the test server's build).
 *  2. Only while a patch has no Mayhem notes yet: the PBE change tracker's tags as frozen when the patch went live
 *     (data/analysis/forecast_snapshots, forecast_scorecard.py). Those are Summoner's Rift kit changes, which moved
 *     Mayhem win rates no more than untouched champions (same study: 1.00 vs 0.96 pts), so the notes replace them. */
export type PatchChanges = Record<string, Record<string, "buff" | "nerf">>;

type Snapshot = { patch?: string; entries?: { alias?: string; tag?: string }[] };
type Notes = { patches?: { gameVersion: string; noMayhemSection?: boolean; champions?: { name: string; changes?: string[] }[] }[] };

// Modifier lines and which way is better for the champion. Kit lines (W Cooldown, Q2 Damage...) aren't read: the
// mark stays off rather than guess.
const BETTER: [RegExp, 1 | -1][] = [
  [/^damage dealt$/, 1],
  [/^damage (taken|received)$/, -1],
  [/^(healing|healing done)$/, 1],
  [/^(shielding|shielding done|shield modifier)$/, 1],
  [/^tenacity$/, 1],
  [/^ability haste$/, 1],
  [/^total attack speed( increase)?$/, 1],
  [/^energy regen(eration)?$/, 1],
];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const BY_NAME = new Map(Object.entries(championNames as Record<string, string>).map(([alias, name]) => [norm(name), alias]));

/** "Damage Taken: 110% ⇒ 105%" -> 1 (better for the champion), -1 (worse), 0 (not a modifier line or no change). */
export function lineDirection(line: string): -1 | 0 | 1 {
  const m = line.match(/^([^:]+):\s*([-+]?\d+(?:\.\d+)?)\s*%?\s*(?:⇒|=>|→|->)\s*([-+]?\d+(?:\.\d+)?)\s*%?\s*$/);
  if (!m) return 0;
  const rule = BETTER.find(([re]) => re.test(m[1].trim().toLowerCase()));
  const delta = Number(m[3]) - Number(m[2]);
  if (!rule || !delta) return 0;
  return (Math.sign(delta) * rule[1]) as -1 | 1;
}

/** Marks from Mayhem notes champion entries: buff when every modifier line helps, nerf when every one hurts, no mark
 *  for mixed changes or kit-only lines. */
export function notesMarks(champions: { name: string; changes?: string[] }[]): Record<string, "buff" | "nerf"> {
  const out: Record<string, "buff" | "nerf"> = {};
  for (const c of champions) {
    const alias = BY_NAME.get(norm(c.name));
    const dirs = new Set((c.changes ?? []).map(lineDirection).filter((d) => d !== 0));
    if (alias && dirs.size === 1) out[alias] = dirs.has(1) ? "buff" : "nerf";
  }
  return out;
}

export function patchChanges(): PatchChanges {
  const out: PatchChanges = {};
  const dir = "data/analysis/forecast_snapshots";
  if (repoHas(dir)) {
    for (const f of readdirSync(repoPath(dir)).filter((x) => x.endsWith(".json"))) {
      const s = readRepoJson<Snapshot>(`${dir}/${f}`);
      if (!s?.patch) continue;
      const marks: Record<string, "buff" | "nerf"> = {};
      for (const e of s.entries ?? []) if (e.alias && (e.tag === "buff" || e.tag === "nerf")) marks[e.alias] = e.tag;
      out[s.patch] = marks;
    }
  }
  for (const p of readRepoJson<Notes>("data/official/patch_notes.json")?.patches ?? []) {
    if (p.gameVersion && !p.noMayhemSection) out[p.gameVersion] = notesMarks(p.champions ?? []);
  }
  return out;
}
