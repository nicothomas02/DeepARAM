/**
 * The TS engine behind golden-replay.ts's --cmd protocol: the reference a native engine (the C++ app rebuild) mirrors.
 * Reads data.json (--data), one call per line of --in ({"fn", "args"}), and writes one output line per call to --out.
 *   npx vite-node --config vitest.config.ts scripts/practice-sim/engine-cli.ts --data data.json --in calls --out outs
 */
import { readFileSync, writeFileSync } from "node:fs";
import * as E from "@/lib/engine/build-engine";
import { rankPicks, teamEdge } from "@/lib/team-fit-score";

const arg = (k: string) => process.argv[process.argv.indexOf(k) + 1];
const data = JSON.parse(readFileSync(arg("--data"), "utf8"));
const champ = new Map((data.champs as { id: string }[]).map((c) => [c.id, c]));
const out: string[] = [];
for (const line of readFileSync(arg("--in"), "utf8").split("\n")) {
  if (!line.trim()) continue;
  const { fn, args: a } = JSON.parse(line);
  try {
    const r = fn === "rankPicks" ? rankPicks(data.fit, a.allies, a.options)
      : fn === "teamEdge" ? teamEdge(data.fit, a.team)
      : fn === "rankAugments" ? E.rankAugments(data.picks, a.champ, a.taken, a.opts)
      : fn === "rerollAdvice" ? E.rerollAdvice(data.picks, a.ranked, a.offered, a.taken, a.opts)
      : fn === "plan" ? E.plan({ champ: champ.get(a.champ) as never, kinds: data.kinds, picks: data.picks, fit: data.fit, game: a.game, taken: a.taken })
      : (() => { throw new Error(`unknown fn ${fn}`); })();
    out.push(JSON.stringify(r ?? null));
  } catch (e) { out.push(JSON.stringify({ error: String(e) })); }
}
writeFileSync(arg("--out"), out.join("\n") + "\n");
