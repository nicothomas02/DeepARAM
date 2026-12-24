import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { publicCookData } from "../../scripts/public-strip.mjs";

// The owner's numbers (augment win rates, lib/owner-view.ts) reach the signed-in owner and nobody else (Nico 2026-12-24:
// "make sure the public site is separate from it"). Sessions and cookies are stubbed; the routes run as they are.

const session = vi.hoisted(() => ({ token: undefined as string | undefined, owner: false as boolean | null }));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "deeparam-session" && session.token ? { name, value: session.token } : undefined) }),
}));
vi.mock("@/lib/account-session", () => ({
  sessionAccount: async (token: string | undefined) =>
    token && session.owner !== null ? { id: "acc", email: null, owner: session.owner, method: "password", created: 0 } : null,
}));
vi.mock("@/generated/owner-points.json", () => ({
  default: {
    tierList: { "1001": { lift: 0.0123, edge: 1.5, spread: 0.02, best: "Ahri", wr: 0.5432, score: 71 } },
    augments: { "1001": { edge: 1.5, best: [["Ahri", 0.03]], champions: {}, wr: 0.5432, rank: 4, score: 71 } },
    champions: { Ahri: { rows: { "1001": [0.03, 1.5, 1.2, 0.55, 70] }, pairs: [] } },
    patches: { "16.23": [0.011, 0.004] },
    home: { chef: 0.5611 },
  },
}));
vi.mock("@/lib/accounts", async (orig) => ({
  ...(await orig<typeof import("@/lib/accounts")>()),
  currentAccount: async () => (session.token && session.owner !== null ? { id: "acc", email: null, owner: Boolean(session.owner), method: "password", created: 0 } : null),
  accountView: async () => ({ id: "acc", owner: Boolean(session.owner), data: { settings: {} } }),
}));

const points = (view: string, id?: string) =>
  import("@/app/api/owner/points/route").then(({ GET }) =>
    GET(new NextRequest(`https://deeparam.com/api/owner/points?view=${view}${id ? `&id=${id}` : ""}`)),
  );
const VIEWS: [string, string?][] = [["tierList"], ["augments", "1001"], ["champions", "Ahri"], ["patches"], ["home"]];

beforeEach(() => {
  session.token = undefined;
  session.owner = false;
});

describe("/api/owner/points", () => {
  it("gives the signed-in owner every view, never cached", async () => {
    session.token = "t".repeat(43);
    session.owner = true;
    for (const [view, id] of VIEWS) {
      const res = await points(view, id);
      expect(res.status, view).toBe(200);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(JSON.stringify(await res.json())).toMatch(/0\.5432|0\.011|0\.5611|0\.03/);
    }
  });

  it("refuses a signed-out visitor, a signed-in player who isn't the owner, and an ended session", async () => {
    for (const who of ["signed out", "player", "ended"] as const) {
      session.token = who === "signed out" ? undefined : "t".repeat(43);
      session.owner = who === "ended" ? null : false;
      for (const [view, id] of VIEWS) {
        const res = await points(view, id);
        expect(res.status, `${who} ${view}`).toBe(401);
        expect(res.headers.get("cache-control")).toBe("private, no-store");
        const text = await res.text();
        expect(text).not.toMatch(/0\.5432|0\.011|0\.5611|0\.0123/);
      }
    }
  });
});

describe("GET /api/account keeps the owner flag in step with the server", () => {
  const account = () => import("@/app/api/account/route").then(({ GET }) => GET(new NextRequest("https://deeparam.com/api/account")));
  const flag = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith("deeparam-admin-ui="));

  it("sets it for the owner (so a browser that lost it gets the numbers back)", async () => {
    session.token = "t".repeat(43);
    session.owner = true;
    const res = await account();
    expect(res.status).toBe(200);
    expect(flag(res)).toMatch(/^deeparam-admin-ui=1;/);
    expect(flag(res)).toMatch(/Max-Age=\d{6,}/);
    expect(flag(res)).not.toMatch(/HttpOnly/i);
  });

  it("clears it for anyone else who is signed in", async () => {
    session.token = "t".repeat(43);
    session.owner = false;
    const res = await account();
    expect(res.status).toBe(200);
    expect(flag(res)).toMatch(/^deeparam-admin-ui=;/);
    expect(flag(res)).not.toMatch(/admin-ui=1/);
  });
});

describe("public Chef Specials data", () => {
  it("drops augment win rates and the core's win rate, and keeps the rest", () => {
    const src = `window.COOK_DATA = ${JSON.stringify(
      {
        meta: { champion_count: 1 },
        builds: [
          {
            id: "x",
            champion_win_rate: 0.51,
            core_win_rate: 0.5611,
            tier: "A",
            augments: [{ id: 1001, name: "A", win_rate: 0.5432, win_rank: 4, pick_rate: 0.08, core: true }],
          },
        ],
      },
      null,
      1,
    )};\n`;
    const out = publicCookData(src);
    expect(out.startsWith("window.COOK_DATA = ")).toBe(true);
    expect(out).not.toMatch(/win_rank|core_win_rate|"win_rate"|0\.5432|0\.5611/);
    const data = JSON.parse(out.replace(/^window\.COOK_DATA = /, "").replace(/;\s*$/, ""));
    expect(data.builds[0].augments[0]).toEqual({ id: 1001, name: "A", pick_rate: 0.08, core: true });
    expect(data.builds[0].champion_win_rate).toBe(0.51);
    expect(data.meta).toEqual({ champion_count: 1 });
  });
});
