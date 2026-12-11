// Where the site's Recommended (DeepScore) core and the apps' default core (most played core inside the best build)
// differ, per champion; also writes both as card-path dumps for research/build-path/card_fair.py.
//   cd web && npx vite-node --config vitest.config.ts ../research/rule-audit/popularity_gap.ts out.json [app.json rec.json]
import { writeFileSync } from "node:fs";
import { championPage } from "../../web/src/lib/champion-page";
import { quickBuilds } from "../../web/src/lib/quick-build";
import { buildOrder } from "../../web/src/lib/card-score";
import championIds from "../../web/src/data/champion-ids.json";

const BOOTS = new Set([1001, 3006, 3008, 3009, 3020, 3047, 3111, 3117, 3158, 2422]);
const key = (xs: number[]) => xs.map((i) => i % 10000).filter((i) => !BOOTS.has(i)).sort().join(",");
type Row = Parameters<typeof buildOrder>[0] & { full?: { items: number[] }[] };
const path = (r: Row) => [...buildOrder(r), ...(r.full ?? []).map((x) => x.items[0])];
const rows: unknown[] = [];
const app: Record<number, number[]> = {}, rec: Record<number, number[]> = {};
let n = 0, diff = 0;
for (const q of quickBuilds()) {
  const p = championPage(q.id);
  if (!p) continue;
  n++;
  const cid = (championIds as Record<string, number>)[q.id];
  const main = p.builds.length > 1 ? p.builds[0] : null;
  const a = (main ? main.core : p.core[0]) as Row | undefined;
  const r = (p.recommended?.core ?? a) as Row | undefined;
  if (!a || !r) continue;
  app[cid] = path(a);
  rec[cid] = path(r);
  if (key(buildOrder(a)) !== key(buildOrder(r))) {
    diff++;
    rows.push({ champ: q.id, app: buildOrder(a), appWin: a.winRate, appGames: a.games, rec: buildOrder(r), recWin: r.winRate, recGames: r.games, appPath: app[cid], recPath: rec[cid] });
  }
}
writeFileSync(process.argv[2] ?? "/tmp/popgap.json", JSON.stringify({ champions: n, differ: diff, rows }, null, 1));
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(app));
if (process.argv[4]) writeFileSync(process.argv[4], JSON.stringify(rec));
console.log({ champions: n, differ: diff });
