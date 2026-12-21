import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { McpIndex } from "./data";

// A small, read-only MCP server (Model Context Protocol, Streamable HTTP transport without sessions): AI assistants
// send JSON-RPC requests to /mcp (public tools) or /mcp/owner (public tools plus the owner's own stats, OAuth only).
// Every answer is plain JSON text. The public tools read the files scripts/mcp-data.ts writes to public/mcp-data/.

export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export const SERVER_INFO = { name: "DeepARAM", title: "DeepARAM: ARAM Mayhem builds and stats", version: "1.0.0" };

export type Json = Record<string, unknown>;
export type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Json;
  annotations?: Json;
  run: (args: Json, req: Request) => Promise<unknown>;
};

export class ToolError extends Error {}

// ---- public data -------------------------------------------------------------------------------------------------

type Assets = { fetch(req: Request): Promise<Response> };
const cache = new Map<string, Promise<unknown>>();

/** A file under public/mcp-data/ (served by the static assets on Cloudflare, by the dev server elsewhere), or null. */
export function mcpFile<T>(path: string, req: Request): Promise<T | null> {
  let p = cache.get(path) as Promise<T | null> | undefined;
  if (!p) {
    const url = new URL(`/mcp-data/${path}`, req.url);
    let assets: Assets | undefined;
    try {
      assets = (getCloudflareContext().env as unknown as { ASSETS?: Assets }).ASSETS;
    } catch {
      // not on Cloudflare
    }
    // The dev server's stand-in for ASSETS serves the last Cloudflare build's files, so fall back to a plain fetch.
    p = (assets ? assets.fetch(new Request(url)).then((r) => (r.ok ? r : fetch(url))) : fetch(url))
      .then((r) => (r.ok ? (r.json() as Promise<T>) : null))
      .catch(() => null);
    p.then((v) => v === null && cache.delete(path));
    if (cache.size > 300) cache.clear();
    cache.set(path, p);
  }
  return p;
}

const fold = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

/** The best match for a name in a list (exact, then starts with, then contains), so "tf" or "Twisted" finds a champion. */
function find<T>(list: T[], query: string, keys: (x: T) => string[]): T | null {
  const q = fold(query);
  if (!q) return null;
  const all = list.map((x) => ({ x, k: keys(x).map(fold) }));
  return (
    all.find((e) => e.k.includes(q))?.x ??
    all.find((e) => e.k.some((k) => k.startsWith(q)))?.x ??
    all.find((e) => e.k.some((k) => k.includes(q)))?.x ??
    null
  );
}

const NICKNAMES: Record<string, string> = { tf: "TwistedFate", mf: "MissFortune", asol: "AurelionSol", j4: "JarvanIV", kog: "KogMaw", lb: "Leblanc", ww: "Warwick", gp: "Gangplank", mundo: "DrMundo", noc: "Nocturne", cass: "Cassiopeia", heim: "Heimerdinger", naut: "Nautilus", liss: "Lissandra", blitz: "Blitzcrank", yi: "MasterYi", ez: "Ezreal", kass: "Kassadin", fid: "Fiddlesticks", morde: "Mordekaiser", voli: "Volibear", tk: "TahmKench", vlad: "Vladimir", xin: "XinZhao" };

export async function index(req: Request): Promise<McpIndex> {
  const i = await mcpFile<McpIndex>("index.json", req);
  if (!i) throw new ToolError("DeepARAM's data isn't available right now. Try again in a minute.");
  return i;
}

export async function findChampion(req: Request, query: unknown) {
  if (typeof query !== "string" || !query.trim()) throw new ToolError("Give a champion name.");
  const i = await index(req);
  const nick = NICKNAMES[fold(query)];
  const c = (nick && i.champions.find((x) => x.id === nick)) || find(i.champions, query, (x) => [x.name, x.id]);
  if (!c) throw new ToolError(`No champion matches "${query}".`);
  return c;
}

const str = (v: unknown, name: string) => {
  if (typeof v !== "string" || !v.trim()) throw new ToolError(`Missing "${name}".`);
  return v.slice(0, 80);
};
const int = (v: unknown, def: number, min: number, max: number) => (Number.isFinite(Number(v)) ? Math.max(min, Math.min(max, Math.round(Number(v)))) : def);

const obj = (properties: Json, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const READ_ONLY = { readOnlyHint: true, openWorldHint: false };

const TOOLS: Tool[] = [
  {
    name: "tier_list",
    title: "Champion tier list",
    description:
      "ARAM Mayhem champion tier list for the live patch, best first: tier letter, DeepScore (0-100, DeepARAM's overall rating) and win and pick rates as fractions. Filter by tier or take the top N.",
    inputSchema: obj({
      tier: { type: "string", description: "Only this tier letter (S, A, B, C, D)." },
      limit: { type: "integer", description: "How many champions (default 20, max 200)." },
    }),
    async run(a, req) {
      const i = await index(req);
      const tier = typeof a.tier === "string" ? a.tier.trim().toUpperCase() : "";
      const list = i.champions.filter((c) => !tier || c.tier === tier).slice(0, int(a.limit, 20, 1, 200));
      return { patch: i.patch, champions: list, url: "https://deeparam.com/tier-list" };
    },
  },
  {
    name: "champion_build",
    title: "Champion build",
    description:
      "One champion's recommended ARAM Mayhem build on the live patch: tier, DeepScore, skill order, summoner spells, starting items, core and full six-item build, items to rush, situational items with when to buy them, other build styles with their DeepScore, augments that upgrade items, the most picked augments per rarity (by pick rate) and the champion's Mayhem balance changes.",
    inputSchema: obj({ champion: { type: "string", description: "Champion name, e.g. \"Ashe\" or \"Twisted Fate\"." } }, ["champion"]),
    async run(a, req) {
      const c = await findChampion(req, a.champion);
      const data = await mcpFile(`champion/${c.id.toLowerCase()}.json`, req);
      if (!data) throw new ToolError(`No build for ${c.name} yet.`);
      return data;
    },
  },
  {
    name: "simulator_results",
    title: "Fight simulator results",
    description:
      "DeepARAM fight simulator results for one champion: its numbers per fight (damage per second, damage taken, mitigated, healing, shields, ally heals and shields, crowd control seconds, time alive) with its players' most common build, and the best build the simulator found for each of those stats.",
    inputSchema: obj({ champion: { type: "string", description: "Champion name." } }, ["champion"]),
    async run(a, req) {
      const c = await findChampion(req, a.champion);
      const data = await mcpFile(`sim/${c.id.toLowerCase()}.json`, req);
      if (!data) throw new ToolError(`No simulator results for ${c.name} yet.`);
      return data;
    },
  },
  {
    name: "augment",
    title: "Augment",
    description: "An ARAM Mayhem augment: its pick rate and rank among all augments, and the champions who pick it most (pick rates as fractions).",
    inputSchema: obj({ augment: { type: "string", description: "Augment name, e.g. \"Jeweled Gauntlet\"." } }, ["augment"]),
    async run(a, req) {
      const i = await index(req);
      const q = str(a.augment, "augment");
      const hit = find(i.augments, q, (x) => [x.name, x.slug]);
      if (!hit) throw new ToolError(`No augment matches "${q}".`);
      return mcpFile(`augment/${hit.slug}.json`, req);
    },
  },
  {
    name: "item",
    title: "Item",
    description: "An item in ARAM Mayhem: cost, stats, tier, DeepScore among items of its tier, its recipe, and the champions who build it most with their pick and win rates.",
    inputSchema: obj({ item: { type: "string", description: "Item name, e.g. \"Infinity Edge\"." } }, ["item"]),
    async run(a, req) {
      const i = await index(req);
      const q = str(a.item, "item");
      const hit = find(i.items, q, (x) => [x.name, x.slug]);
      if (!hit) throw new ToolError(`No item matches "${q}".`);
      return mcpFile(`item/${hit.slug}.json`, req);
    },
  },
  {
    name: "top_items",
    title: "Item tier list",
    description: "Items ranked by DeepScore within a tier (legendary by default).",
    inputSchema: obj({
      tier: { type: "string", description: "Item tier: legendary (default), epic, boots, starter, consumable..." },
      limit: { type: "integer", description: "How many (default 20, max 200)." },
    }),
    async run(a, req) {
      const i = await index(req);
      const tier = typeof a.tier === "string" && a.tier.trim() ? a.tier.trim().toLowerCase() : "legendary";
      const list = i.items.filter((x) => x.tier.toLowerCase() === tier && x.deepScore !== null).sort((x, y) => (y.deepScore ?? 0) - (x.deepScore ?? 0));
      return { patch: i.patch, tier, items: list.slice(0, int(a.limit, 20, 1, 200)) };
    },
  },
  {
    name: "most_picked_augments",
    title: "Most picked augments",
    description: "ARAM Mayhem augments by pick rate on the live patch (how often they're taken when offered, as fractions).",
    inputSchema: obj({ limit: { type: "integer", description: "How many (default 30, max 300)." } }),
    async run(a, req) {
      const i = await index(req);
      return { patch: i.patch, augments: i.augments.slice(0, int(a.limit, 30, 1, 300)) };
    },
  },
  {
    name: "pbe_changes",
    title: "PBE changes",
    description: "Upcoming ARAM Mayhem changes on the PBE (test server) versus the live patch: champions, items and augments, each with its changed lines and a likely buff/nerf verdict. Filter by kind or name.",
    inputSchema: obj({
      kind: { type: "string", enum: ["champion", "item", "augment"], description: "Only this kind." },
      name: { type: "string", description: "Only entries whose name contains this." },
    }),
    async run(a, req) {
      const d = await mcpFile<{ changes: { kind: string; name: string }[] } & Json>("pbe.json", req);
      if (!d) throw new ToolError("No PBE changes right now.");
      const q = typeof a.name === "string" ? fold(a.name) : "";
      return { ...d, changes: d.changes.filter((c) => (!a.kind || c.kind === a.kind) && (!q || fold(c.name).includes(q))) };
    },
  },
  {
    name: "search",
    title: "Search",
    description: "Find champions, augments and items by name; returns what matched and which tool to use for details.",
    inputSchema: obj({ query: { type: "string", description: "Part of a name." } }, ["query"]),
    async run(a, req) {
      const i = await index(req);
      const q = fold(str(a.query, "query"));
      const hit = (s: string) => fold(s).includes(q);
      return {
        champions: i.champions.filter((c) => hit(c.name) || hit(c.id)).slice(0, 10).map((c) => c.name),
        augments: i.augments.filter((x) => hit(x.name)).slice(0, 10).map((x) => x.name),
        items: i.items.filter((x) => hit(x.name)).slice(0, 10).map((x) => x.name),
        next: "champion_build for a champion, augment for an augment, item for an item.",
      };
    },
  },
];
export const PUBLIC_TOOLS: Tool[] = TOOLS.map((t) => ({ ...t, annotations: { ...READ_ONLY, title: t.title } }));

// ---- JSON-RPC ----------------------------------------------------------------------------------------------------

type RpcRequest = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Json };

const rpcError = (id: RpcRequest["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

const INSTRUCTIONS =
  "DeepARAM answers questions about League of Legends' ARAM Mayhem mode on the live patch: champion tiers and builds, items, augments, fight simulator results and PBE changes. Rates are fractions (0.52 = 52%). DeepScore is a 0-100 rating. Link the deeparam.com page given in a result's url when useful.";

async function handle(msg: RpcRequest, tools: Tool[], req: Request, instructions: string): Promise<unknown | null> {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) return rpcError(null, -32600, "Invalid request");
  const id = msg.id;
  if (typeof msg.method !== "string") return rpcError(id, -32600, "Invalid request");
  const isNotification = id === undefined;
  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion ?? "");
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions,
        },
      };
    }
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return {
        jsonrpc: "2.0",
        id,
        result: { tools: tools.map(({ run: _run, ...t }) => t) },
      };
    case "tools/call": {
      const name = msg.params?.name;
      const tool = tools.find((t) => t.name === name);
      if (!tool) return rpcError(id, -32602, `Unknown tool: ${String(name)}`);
      const args = (msg.params?.arguments ?? {}) as Json;
      try {
        const out = await tool.run(typeof args === "object" && args ? args : {}, req);
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out && typeof out === "object" && !Array.isArray(out) ? out : { result: out } } };
      } catch (e) {
        const text = e instanceof ToolError ? e.message : "Something went wrong reading DeepARAM's data.";
        if (!(e instanceof ToolError)) console.error("mcp tool", tool.name, e);
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text }], isError: true } };
      }
    }
    default:
      if (isNotification) return null;
      return rpcError(id, -32601, `Method not found: ${msg.method}`);
  }
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Protocol-Version, Mcp-Session-Id",
  "Access-Control-Expose-Headers": "WWW-Authenticate",
};
export const noStore = { "Cache-Control": "no-store", ...CORS };

export const options = () => new Response(null, { status: 204, headers: CORS });

/** GET: this server has no server-to-client stream. */
export const getNotAllowed = () => new Response("Method not allowed", { status: 405, headers: { Allow: "POST, OPTIONS", ...noStore } });

/** Answers one POSTed JSON-RPC message or batch. */
export async function serve(req: Request, tools: Tool[], instructions = INSTRUCTIONS): Promise<Response> {
  const text = await req.text();
  if (text.length > 100_000) return Response.json(rpcError(null, -32600, "Request too large"), { status: 413, headers: noStore });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json(rpcError(null, -32700, "Parse error"), { status: 400, headers: noStore });
  }
  const batch = Array.isArray(body);
  if (batch && ((body as unknown[]).length === 0 || (body as unknown[]).length > 20))
    return Response.json(rpcError(null, -32600, "Send 1 to 20 requests per batch."), { status: 400, headers: noStore });
  const msgs = (batch ? (body as unknown[]) : [body]) as RpcRequest[];
  const out = (await Promise.all(msgs.map((m) => handle(m, tools, req, instructions)))).filter((r) => r !== null);
  if (!out.length) return new Response(null, { status: 202, headers: noStore });
  return Response.json(batch ? out : out[0], { headers: noStore });
}

export { INSTRUCTIONS };
