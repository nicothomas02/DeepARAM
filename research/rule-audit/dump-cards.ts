// Dump the live card for every champion, as the site page and the apps' overlay (quick-build) each see it, so two
// trees can be compared and the fair test (research/build-path/card_fair.py) can score the paths.
//   cd web && npx vite-node --config vitest.config.ts ../research/rule-audit/dump-cards.ts out.json
import { writeFileSync } from "node:fs";
import { championPage } from "../../web/src/lib/champion-page";
import { quickBuilds } from "../../web/src/lib/quick-build";
import { buildOrder } from "../../web/src/lib/card-score";
import championIds from "../../web/src/data/champion-ids.json";
import { RULES } from "../../web/src/lib/engine/build-engine";

// OFF=rule1,rule2 turns those engine rules off for the run (research/weights rule fits)
for (const r of (process.env.OFF ?? "").split(",").filter(Boolean)) (RULES as Record<string, { on: boolean }>)[r].on = false;

const out: Record<string, unknown> = {};
const ids = (xs: { id?: number }[]) => xs.map((x) => x.id ?? -1);
for (const q of quickBuilds()) {
  const p = championPage(q.id);
  if (!p) continue;
  const cid = (championIds as Record<string, number>)[q.id];
  const main = p.builds.length > 1 ? p.builds[0] : null;
  const core = main ? main.core : p.core[0];
  const siteStart = main ? main.start : p.cardStart;
  const sitePath = core ? [...buildOrder(core), ...(core.full ?? []).map((r) => r.items[0])] : [];
  out[cid] = {
    alias: q.id,
    site: {
      start: siteStart?.items ?? [],
      path: sitePath,
      boots: core?.boots ?? null,
      bootsAt: core?.bootsAt ?? null,
      situational: (main ? main.situational : p.situational).map((s) => [s.situation, s.options[0]?.items[0]]),
      skills: (main ? main.skills[0]?.max : p.skills[0]?.max) ?? [],
      style: main?.style ?? null,
    },
    app: {
      start: ids(q.start),
      path: [...ids(q.items), ...ids(q.full)],
      situational: q.situational.filter((s) => !s.augments).map((s) => [s.when, s.id]),
      skills: q.skills,
      spells: ids(q.spells),
      style: q.builds[0]?.style ?? null,
    },
  };
}
writeFileSync(process.argv[2] ?? "cards.json", JSON.stringify(out));
console.log("champions", Object.keys(out).length);
