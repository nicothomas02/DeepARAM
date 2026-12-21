import { beforeAll, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

// The MCP servers (app/mcp, lib/mcp): JSON-RPC handling, the public tools' privacy rules, the owner OAuth flow and
// the owner's own tools, against an in-memory SQLite standing in for the PROFILES D1 database.

// node:sqlite (Node 22) has no types in this project's @types/node yet.
type Sqlite = {
  exec(sql: string): void;
  prepare(sql: string): { get(...a: unknown[]): unknown; all(...a: unknown[]): unknown[]; run(...a: unknown[]): { changes: number | bigint } };
};
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: new (path: string) => Sqlite };
const sqlite = new DatabaseSync(":memory:");
type Bound = { sql: string; args: unknown[] };
const stmt = (sql: string, args: unknown[] = []) => {
  const b: Bound = { sql, args };
  const norm = (v: unknown) => (typeof v === "boolean" ? Number(v) : v) as never;
  return {
    bind: (...v: unknown[]) => stmt(sql, v),
    first: async () => (sqlite.prepare(b.sql).get(...b.args.map(norm)) as unknown) ?? null,
    all: async () => ({ results: sqlite.prepare(b.sql).all(...b.args.map(norm)) }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(b.sql).run(...b.args.map(norm)).changes) } }),
  };
};
const fakeDb = { prepare: (sql: string) => stmt(sql), batch: async (s: { run(): Promise<unknown> }[]) => { for (const x of s) await x.run(); } };

vi.mock("@/lib/accounts", () => ({ db: async () => fakeDb, currentAccount: async () => null }));
vi.mock("@/generated/owner-points.json", () => ({
  default: {
    tierList: { "1": { lift: 0.02, edge: 0.01, spread: 0.01, best: "Ashe", wr: 0.53, score: 71 } },
    augments: { "1": { edge: 0.01, best: [["Ashe", 0.04]], champions: {}, wr: 0.53, rank: 3, score: 71 } },
    champions: { Ashe: { rows: { "1": [0.04, 0.01, 0.01, 0.55, 80] }, pairs: [] } },
    patches: {},
    home: { chef: null },
  },
}));

const INDEX = {
  patch: "26.24",
  champions: [
    { id: "Ashe", name: "Ashe", tier: "A", deepScore: 60, winRate: 0.52, pickRate: 0.1 },
    { id: "TwistedFate", name: "Twisted Fate", tier: "S", deepScore: 88, winRate: 0.56, pickRate: 0.12 },
  ],
  augments: [{ id: 1, slug: "accelerating-sorcery", name: "Accelerating Sorcery", pickRate: 0.3 }],
  items: [{ id: 3031, slug: "infinity-edge", name: "Infinity Edge", tier: "legendary", deepScore: 70, cost: 3450 }],
};
const FILES: Record<string, unknown> = {
  "index.json": INDEX,
  "champion/twistedfate.json": { id: "TwistedFate", name: "Twisted Fate", core: ["Lich Bane"] },
  "augment/accelerating-sorcery.json": { name: "Accelerating Sorcery", pickRate: 0.3 },
};
vi.stubGlobal("fetch", async (u: string | URL | Request) => {
  const path = new URL(u instanceof Request ? u.url : u).pathname.replace(/^\/mcp-data\//, "");
  return path in FILES ? Response.json(FILES[path]) : new Response("no", { status: 404 });
});

const { PUBLIC_TOOLS, serve } = await import("@/lib/mcp/server");
const oauth = await import("@/lib/mcp/oauth");
const { ownerTools } = await import("@/lib/mcp/owner");

const rpc = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://deeparam.com/mcp", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
const call = async (tools: typeof PUBLIC_TOOLS, name: string, args: unknown = {}) => {
  const r = await (await serve(rpc({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }), tools)).json();
  return { error: r.result.isError === true, data: r.result.isError ? r.result.content[0].text : JSON.parse(r.result.content[0].text) };
};

describe("MCP JSON-RPC", () => {
  it("initializes, lists read-only tools and answers notifications with 202", async () => {
    const init = await (await serve(rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }), PUBLIC_TOOLS)).json();
    expect(init.result.protocolVersion).toBe("2025-06-18");
    expect(init.result.capabilities.tools).toBeDefined();
    const list = await (await serve(rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }), PUBLIC_TOOLS)).json();
    expect(list.result.tools.length).toBe(PUBLIC_TOOLS.length);
    for (const t of list.result.tools) {
      expect(t.annotations.readOnlyHint).toBe(true);
      expect(t).not.toHaveProperty("run");
    }
    expect((await serve(rpc({ jsonrpc: "2.0", method: "notifications/initialized" }), PUBLIC_TOOLS)).status).toBe(202);
    expect((await (await serve(rpc({ jsonrpc: "2.0", id: 3, method: "nope" }), PUBLIC_TOOLS)).json()).error.code).toBe(-32601);
    expect((await serve(new Request("https://deeparam.com/mcp", { method: "POST", body: "{" }), PUBLIC_TOOLS)).status).toBe(400);
    expect((await (await serve(rpc(null), PUBLIC_TOOLS)).json()).error.code).toBe(-32600);
    const mixed = await (await serve(rpc([null, { jsonrpc: "2.0", id: 9, method: "ping" }]), PUBLIC_TOOLS)).json();
    expect(mixed.map((r: { id: unknown }) => r.id)).toEqual([null, 9]);
    const big = Array.from({ length: 21 }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "ping" }));
    expect((await serve(rpc(big), PUBLIC_TOOLS)).status).toBe(400);
  });

  it("finds champions by name, nickname or part of a name", async () => {
    for (const q of ["Twisted Fate", "tf", "twisted"]) expect((await call(PUBLIC_TOOLS, "champion_build", { champion: q })).data.name).toBe("Twisted Fate");
    const miss = await call(PUBLIC_TOOLS, "champion_build", { champion: "Zzzz" });
    expect(miss.error).toBe(true);
    expect(miss.data).toMatch(/No champion/);
  });

  it("keeps augment win rates and scores out of the public tools", async () => {
    const names = PUBLIC_TOOLS.map((t) => t.name);
    expect(names).not.toContain("augment_numbers");
    expect(names.some((n) => n.startsWith("my_"))).toBe(false);
    const list = await call(PUBLIC_TOOLS, "most_picked_augments");
    expect(Object.keys(list.data.augments[0]).sort()).toEqual(["id", "name", "pickRate", "slug"]);
  });
});

describe("public MCP data", () => {
  it("never carries augment win rates, scores or tiers, nor names where data comes from", async () => {
    const { mcpChampion, mcpAugment } = await import("@/lib/mcp/data");
    const c = JSON.stringify(mcpChampion("Ashe"));
    const a = JSON.stringify(mcpAugment("accelerating-sorcery"));
    for (const s of [c, a]) expect(s).not.toMatch(/aramhex|101\.qq|tencent|lolalytics/i);
    const champ = mcpChampion("Ashe")!;
    for (const list of Object.values(champ.mostPickedAugments)) for (const x of list) expect(Object.keys(x).sort()).toEqual(["name", "pickRate"]);
    expect(Object.keys(mcpAugment("accelerating-sorcery") ?? {})).not.toEqual(expect.arrayContaining(["winRate"]));
  }, 60_000);
});

describe("owner MCP OAuth", () => {
  const account = "acct-owner";
  beforeAll(() => {
    sqlite.exec(`CREATE TABLE accounts (id TEXT PRIMARY KEY, owner INTEGER NOT NULL DEFAULT 0);
      INSERT INTO accounts VALUES ('acct-owner', 1), ('acct-other', 0);
      CREATE TABLE account_games (account TEXT NOT NULL, game_id TEXT NOT NULL, played INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (account, game_id));`);
    const ins = sqlite.prepare("INSERT INTO account_games VALUES (?, ?, ?, ?)");
    for (let i = 0; i < 6; i++) {
      const me = { puuid: "me", championId: i < 4 ? 22 : 4, stats: { win: i % 2 === 0, kills: i, deaths: 2, assists: 7, totalDamageDealtToChampions: 10_000, playerAugment1: 1, item0: 3031, item1: 3031 } };
      const mate = { championId: 1, teamId: 100, riotIdGameName: "Friend", stats: { kills: 1 } };
      ins.run(account, String(i), Date.now() - i * 3600_000, JSON.stringify({ gameDuration: 1200, gameVersion: "16.24.1", participants: [me, mate] }));
    }
    ins.run("acct-other", "x", Date.now(), JSON.stringify({ participants: [{ puuid: "me", championId: 22, stats: { win: true } }] }));
  });

  it("only accepts sensible redirect addresses", () => {
    expect(oauth.okRedirect("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(oauth.okRedirect("http://localhost:3000/cb")).toBe(true);
    expect(oauth.okRedirect("http://evil.example/cb")).toBe(false);
    expect(oauth.okRedirect("javascript:alert(1)")).toBe(false);
  });

  it("runs the code + PKCE flow once, and refresh tokens rotate", async () => {
    const client = await oauth.registerClient("Test", ["https://claude.ai/api/mcp/auth_callback"]);
    expect(await oauth.getClient(client.id)).toMatchObject({ name: "Test" });
    const verifier = "v".repeat(50);
    const challenge = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const req = { clientId: client.id, redirectUri: client.redirectUris[0], state: "s", codeChallenge: challenge, scope: oauth.SCOPE, resource: "" };
    const pending = await oauth.savePending(req, account);
    expect(await oauth.takePending(pending, "acct-other")).toBeNull(); // another account can't approve it
    const pending2 = await oauth.savePending(req, account);
    const approved = await oauth.takePending(pending2, account);
    expect(approved).toMatchObject({ clientId: client.id });
    const code = await oauth.issueCode(approved!, account);
    await expect(oauth.exchangeCode({ code, clientId: client.id, redirectUri: req.redirectUri, verifier: "w".repeat(50) })).rejects.toThrow(/PKCE/);
    const code2 = await oauth.issueCode(approved!, account);
    const t = await oauth.exchangeCode({ code: code2, clientId: client.id, redirectUri: req.redirectUri, verifier });
    expect(t.token_type).toBe("Bearer");
    await expect(oauth.exchangeCode({ code: code2, clientId: client.id, redirectUri: req.redirectUri, verifier })).rejects.toThrow(); // single use
    const bearer = (tok: string) => new Request("https://deeparam.com/mcp/owner", { headers: { authorization: `Bearer ${tok}` } });
    expect(await oauth.bearerAccount(bearer(t.access_token))).toBe(account);
    expect(await oauth.bearerAccount(bearer("x".repeat(43)))).toBeNull();
    const t2 = await oauth.refresh({ token: t.refresh_token, clientId: client.id });
    await expect(oauth.refresh({ token: t.refresh_token, clientId: client.id })).rejects.toThrow();
    await oauth.revoke(t2.access_token);
    expect(await oauth.bearerAccount(bearer(t2.access_token))).toBeNull();
  });

  it("gives the owner their own record, without other players' names", async () => {
    const tools = [...PUBLIC_TOOLS, ...(await ownerTools(account))];
    const o = (await call(tools, "my_overview")).data;
    expect(o).toMatchObject({ games: 6, wins: 3, winRate: 0.5 });
    expect(o.last10).toHaveLength(6);
    const champs = (await call(tools, "my_champions")).data.champions;
    expect(champs[0]).toMatchObject({ champion: "Ashe", games: 4, wins: 2 });
    const recent = (await call(tools, "my_recent_games", { limit: 3, champion: "Ashe" })).data.games;
    expect(recent).toHaveLength(3);
    expect(recent[0]).toMatchObject({ champion: "Ashe", augments: ["Accelerating Sorcery"], items: ["Infinity Edge", "Infinity Edge"] });
    const one = (await call(tools, "my_champion", { champion: "Ashe" })).data;
    expect(one).toMatchObject({ games: 4, augments: [{ name: "Accelerating Sorcery", games: 4, wins: 2 }], items: [{ name: "Infinity Edge", games: 4, wins: 2 }] });
    expect(JSON.stringify([o, champs, recent, one])).not.toMatch(/Friend/);
    const nums = (await call(tools, "augment_numbers", { augment: "Accelerating Sorcery", champion: "Ashe" })).data;
    expect(nums.augment).toMatchObject({ winRate: 0.53, deepScore: 71 });
    expect(nums.champion.augments[0]).toMatchObject({ augment: "Accelerating Sorcery", winRate: 0.55, deepScore: 80 });
  });
});
