import "server-only";
import { db } from "@/lib/accounts";
import championIds from "@/data/champion-ids.json";
import championNames from "@/data/champion-names.json";
import augmentNames from "@/data/augment-names.json";
import type { OwnerPoints } from "@/lib/owner-view";
// Built before `next build` (scripts/owner-points.ts); bundled in the Worker, never a public file.
import ownerPoints from "@/generated/owner-points.json";
import { findChampion, index, ToolError, type Json, type Tool } from "./server";

// The owner's own tools on /mcp/owner (only with an owner OAuth token, lib/mcp/oauth.ts): their saved games
// (lib/match-history.ts, the same games My Stats shows) and the augment numbers the public site leaves out
// (lib/owner-points.ts). Totals are counted by the database so the Worker stays light. No teammates or other
// players are named.

const POINTS = ownerPoints as unknown as OwnerPoints;
const ALIAS_OF = new Map(Object.entries(championIds as Record<string, number>).map(([alias, id]) => [id, alias]));
const champ = (id: number) => {
  const alias = ALIAS_OF.get(id);
  return alias ? ((championNames as Record<string, string>)[alias] ?? alias) : `Champion ${id}`;
};
const augName = (id: number) => (augmentNames as Record<string, string>)[String(id)] ?? null;
const r3 = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null);
const r1 = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
const int = (v: unknown, def: number, min: number, max: number) => (Number.isFinite(Number(v)) ? Math.max(min, Math.min(max, Math.round(Number(v)))) : def);
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

// Rows of my own participant in each saved game.
const MINE = `FROM account_games g, json_each(g.data, '$.participants') p
  WHERE g.account = ?1 AND json_extract(p.value, '$.puuid') = 'me' AND g.played > ?2`;

const since = (days: unknown) => (Number(days) > 0 ? Date.now() - int(days, 0, 1, 3650) * 86_400_000 : 0);

type Stats = Record<string, number | boolean | undefined>;
type MyRow = { played: number; game_id: string; dur: number; ver: string; me: string };

async function myRows(account: string, where: string, binds: unknown[], limit: number): Promise<{ played: number; id: string; minutes: number; patch: string; me: { championId: number; stats: Stats; spells?: number[] } }[]> {
  const d = await db();
  const { results } = await d
    .prepare(
      `SELECT g.played, g.game_id, json_extract(g.data, '$.gameDuration') AS dur, json_extract(g.data, '$.gameVersion') AS ver, p.value AS me ${MINE} ${where} ORDER BY g.played DESC LIMIT ${limit}`,
    )
    .bind(account, 0, ...binds)
    .all<MyRow>();
  return results.map((r) => ({
    played: r.played,
    id: r.game_id,
    minutes: Math.round((Number(r.dur) || 0) / 6) / 10,
    patch: String(r.ver ?? "").split(".").slice(0, 2).join("."),
    me: JSON.parse(r.me),
  }));
}

export async function ownerTools(account: string): Promise<Tool[]> {
  const itemName = async (req: Request) => {
    const i = await index(req);
    const byId = new Map(i.items.map((x) => [x.id, x.name]));
    return (id: number) => byId.get(id) ?? byId.get(id % 10000) ?? null;
  };
  const obj = (properties: Json, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
  const days = { type: "integer", description: "Only games from the last N days (default: all games)." };

  const tools: Omit<Tool, "annotations">[] = [
    {
      name: "my_overview",
      title: "My ARAM Mayhem overview",
      description:
        "The owner's own ARAM Mayhem record from the games saved to their DeepARAM account: games, wins, win rate, average kills/deaths/assists and damage to champions, first and last game dates, and the last 10 results (W/L, newest first).",
      inputSchema: obj({ days }),
      async run(a) {
        const d = await db();
        const row = await d
          .prepare(
            `SELECT count(*) AS n, sum(json_extract(p.value, '$.stats.win')) AS w, avg(json_extract(p.value, '$.stats.kills')) AS k,
              avg(json_extract(p.value, '$.stats.deaths')) AS de, avg(json_extract(p.value, '$.stats.assists')) AS a,
              avg(json_extract(p.value, '$.stats.totalDamageDealtToChampions')) AS dmg, min(g.played) AS first, max(g.played) AS last ${MINE}`,
          )
          .bind(account, since(a.days))
          .first<{ n: number; w: number; k: number; de: number; a: number; dmg: number; first: number; last: number }>();
        const recent = await d
          .prepare(`SELECT json_extract(p.value, '$.stats.win') AS w ${MINE} ORDER BY g.played DESC LIMIT 10`)
          .bind(account, since(a.days))
          .all<{ w: number }>();
        if (!row?.n) return { games: 0, note: "No saved games yet in that window." };
        return {
          games: row.n,
          wins: row.w,
          winRate: r3(row.w / row.n),
          avgKills: r1(row.k),
          avgDeaths: r1(row.de),
          avgAssists: r1(row.a),
          avgDamageToChampions: Math.round(row.dmg),
          firstGame: day(row.first),
          lastGame: day(row.last),
          last10: recent.results.map((r) => (r.w ? "W" : "L")).join(""),
        };
      },
    },
    {
      name: "my_champions",
      title: "My champions",
      description: "The owner's own record per champion: games, wins, win rate, average K/D/A and damage. Sorted by games (default) or win rate.",
      inputSchema: obj({
        sort: { type: "string", enum: ["games", "winRate"], description: "Sort order (default games)." },
        minGames: { type: "integer", description: "Only champions with at least this many games (default 1; 5 when sorting by win rate)." },
        limit: { type: "integer", description: "How many champions (default 20, max 200)." },
        days,
      }),
      async run(a) {
        const byWr = a.sort === "winRate";
        const min = int(a.minGames, byWr ? 5 : 1, 1, 1000);
        const { results } = await (await db())
          .prepare(
            `SELECT json_extract(p.value, '$.championId') AS c, count(*) AS n, sum(json_extract(p.value, '$.stats.win')) AS w,
              avg(json_extract(p.value, '$.stats.kills')) AS k, avg(json_extract(p.value, '$.stats.deaths')) AS de,
              avg(json_extract(p.value, '$.stats.assists')) AS a, avg(json_extract(p.value, '$.stats.totalDamageDealtToChampions')) AS dmg
              ${MINE} GROUP BY c HAVING n >= ?3 ORDER BY ${byWr ? "1.0 * w / n DESC, n DESC" : "n DESC, w DESC"} LIMIT ?4`,
          )
          .bind(account, since(a.days), min, int(a.limit, 20, 1, 200))
          .all<{ c: number; n: number; w: number; k: number; de: number; a: number; dmg: number }>();
        return {
          champions: results.map((r) => ({
            champion: champ(r.c),
            games: r.n,
            wins: r.w,
            winRate: r3(r.w / r.n),
            kda: `${r1(r.k)}/${r1(r.de)}/${r1(r.a)}`,
            avgDamageToChampions: Math.round(r.dmg),
          })),
        };
      },
    },
    {
      name: "my_recent_games",
      title: "My recent games",
      description: "The owner's most recent saved games, newest first: date, patch, champion, win or loss, K/D/A, damage, length in minutes, augments taken and final items. Optionally only one champion.",
      inputSchema: obj({
        limit: { type: "integer", description: "How many games (default 10, max 30)." },
        champion: { type: "string", description: "Only games on this champion." },
      }),
      async run(a, req) {
        const where: string[] = [];
        const binds: unknown[] = [];
        if (a.champion !== undefined) {
          const c = await findChampion(req, a.champion);
          where.push(`AND json_extract(p.value, '$.championId') = ?3`);
          binds.push((championIds as Record<string, number>)[c.id]);
        }
        const rows = await myRows(account, where.join(" "), binds, int(a.limit, 10, 1, 30));
        const item = await itemName(req);
        return {
          games: rows.map((r) => {
            const s = r.me.stats;
            return {
              date: day(r.played),
              gameId: r.id,
              patch: r.patch,
              champion: champ(r.me.championId),
              result: s.win ? "win" : "loss",
              kda: `${s.kills ?? 0}/${s.deaths ?? 0}/${s.assists ?? 0}`,
              damageToChampions: s.totalDamageDealtToChampions ?? null,
              minutes: r.minutes,
              augments: [1, 2, 3, 4, 5, 6].map((i) => Number(s[`playerAugment${i}`])).filter((x) => x > 0).map((x) => augName(x) ?? `Augment ${x}`),
              items: [0, 1, 2, 3, 4, 5].map((i) => Number(s[`item${i}`])).filter((x) => x > 0).map((x) => item(x) ?? `Item ${x}`),
            };
          }),
        };
      },
    },
    {
      name: "my_champion",
      title: "My games on one champion",
      description: "The owner's own record on one champion: games, win rate, average K/D/A and damage, and the augments and final items they took most, each with games and wins.",
      inputSchema: obj({ champion: { type: "string", description: "Champion name." }, days }, ["champion"]),
      async run(a, req) {
        const c = await findChampion(req, a.champion);
        const cid = (championIds as Record<string, number>)[c.id];
        // Every game on the champion: only the owner's own participant comes back, a few hundred bytes each.
        const { results } = await (await db())
          .prepare(`SELECT p.value AS me ${MINE} AND json_extract(p.value, '$.championId') = ?3 ORDER BY g.played DESC`)
          .bind(account, since(a.days), cid)
          .all<{ me: string }>();
        if (!results.length) return { champion: c.name, games: 0 };
        const item = await itemName(req);
        const augs = new Map<string, [number, number]>();
        const items = new Map<string, [number, number]>();
        let w = 0, k = 0, de = 0, as = 0, dmg = 0;
        for (const r of results) {
          const s = (JSON.parse(r.me) as { stats: Stats }).stats;
          const won = s.win ? 1 : 0;
          w += won;
          k += Number(s.kills) || 0;
          de += Number(s.deaths) || 0;
          as += Number(s.assists) || 0;
          dmg += Number(s.totalDamageDealtToChampions) || 0;
          const add = (m: Map<string, [number, number]>, key: string | null) => {
            if (!key) return;
            const v = m.get(key) ?? [0, 0];
            m.set(key, [v[0] + 1, v[1] + won]);
          };
          // Each augment and item counts once per game, however many copies were held.
          const ids = (keys: string[], name: (id: number) => string | null) =>
            new Set(keys.map((k) => Number(s[k])).filter((x) => x > 0).map(name));
          for (const a of ids([1, 2, 3, 4, 5, 6].map((i) => `playerAugment${i}`), augName)) add(augs, a);
          for (const it of ids([0, 1, 2, 3, 4, 5].map((i) => `item${i}`), item)) add(items, it);
        }
        const top = (m: Map<string, [number, number]>) =>
          [...m].sort((x, y) => y[1][0] - x[1][0]).slice(0, 15).map(([name, [n, won]]) => ({ name, games: n, wins: won }));
        const n = results.length;
        return {
          champion: c.name,
          games: n,
          wins: w,
          winRate: r3(w / n),
          kda: `${r1(k / n)}/${r1(de / n)}/${r1(as / n)}`,
          avgDamageToChampions: Math.round(dmg / n),
          augments: top(augs),
          items: top(items),
        };
      },
    },
    {
      name: "augment_numbers",
      title: "Augment numbers (owner only)",
      description:
        "Owner-only augment numbers the public site hides: for an augment, its live win rate, rank, DeepScore and the champions it boosts most; for a champion, each augment's win-rate boost, estimated win rate and DeepScore on that champion. Give an augment, a champion, or both. Rates are fractions; boosts are win-rate fractions over the champion's own.",
      inputSchema: obj({ augment: { type: "string", description: "Augment name." }, champion: { type: "string", description: "Champion name." } }),
      async run(a, req) {
        if (!a.augment && !a.champion) throw new ToolError("Give an augment, a champion, or both.");
        const i = await index(req);
        let aug: { id: number; name: string } | null = null;
        if (typeof a.augment === "string" && a.augment.trim()) {
          const q = a.augment.toLowerCase().replace(/[^a-z0-9]/g, "");
          const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
          aug = i.augments.find((x) => fold(x.name) === q) ?? i.augments.find((x) => fold(x.name).includes(q)) ?? null;
          if (!aug) throw new ToolError(`No augment matches "${a.augment}".`);
        }
        const out: Json = {};
        if (aug) {
          const t = POINTS.tierList[String(aug.id)];
          const p = POINTS.augments[String(aug.id)];
          out.augment = {
            name: aug.name,
            winRate: r3(t?.wr ?? p?.wr),
            winRateRank: p?.rank ?? null,
            deepScore: t?.score ?? p?.score ?? null,
            boost: r3(t?.lift),
            boostSpreadAcrossChampions: r3(t?.spread),
            bestChampions: (p?.best ?? []).slice(0, 10).map(([alias, boost]) => ({ champion: (championNames as Record<string, string>)[alias] ?? alias, boost: r3(boost) })),
          };
        }
        if (typeof a.champion === "string" && a.champion.trim()) {
          const c = await findChampion(req, a.champion);
          const rows = POINTS.champions[c.id]?.rows ?? {};
          const list = Object.entries(rows)
            .filter(([id]) => !aug || id === String(aug.id))
            .map(([id, [boost, , , wr, score]]) => ({ augment: augName(Number(id)) ?? `Augment ${id}`, boost: r3(boost), winRate: r3(wr), deepScore: score ?? null }))
            .sort((x, y) => (y.deepScore ?? -1) - (x.deepScore ?? -1));
          out.champion = { name: c.name, augments: list.slice(0, aug ? 1 : 40) };
        }
        return out;
      },
    },
  ];
  return tools.map((t) => ({ ...t, annotations: { readOnlyHint: true, openWorldHint: false, title: t.title } }));
}
