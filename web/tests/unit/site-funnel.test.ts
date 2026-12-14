import { describe, expect, it } from "vitest";
import { funnelTotals, optedOut, refKind, routeOf, tally, ROUTES } from "@/lib/funnel";
import { addDays, compare, releaseDays, seriesOf, weekdayFactors } from "@/lib/release-impact";

describe("routeOf", () => {
  it("maps addresses to their route pattern", () => {
    expect(routeOf("/")).toBe("/");
    expect(routeOf("/champions/Ahri")).toBe("/champions/[alias]");
    expect(routeOf("/champions/Ahri/")).toBe("/champions/[alias]");
    expect(routeOf("/champions")).toBe("/champions");
    expect(routeOf("/augments/titans-resolve?x=1#y")).toBe("/augments/[slug]");
    expect(routeOf("/profile/euw1/Some%20One-EUW")).toBe("/profile/[platform]/[riotId]");
    expect(routeOf("/tier-list")).toBe("/tier-list");
    expect(routeOf("/download")).toBe("/download");
  });
  it("puts unknown addresses under other", () => {
    expect(routeOf("/wp-admin")).toBe("other");
    expect(routeOf("/champions/Ahri/extra")).toBe("other");
    expect(ROUTES).toContain("other");
  });
});

describe("refKind", () => {
  it("keeps only the kind of referrer", () => {
    expect(refKind("", "deeparam.com")).toBe("direct");
    expect(refKind("https://www.google.com/", "deeparam.com")).toBe("search");
    expect(refKind("https://duckduckgo.com/?q=aram", "deeparam.com")).toBe("search");
    expect(refKind("https://www.reddit.com/r/ARAM", "deeparam.com")).toBe("social");
    expect(refKind("https://t.co/abc", "deeparam.com")).toBe("social");
    expect(refKind("https://deeparam.com/tier-list", "deeparam.com")).toBe("site");
    expect(refKind("https://example.org/", "deeparam.com")).toBe("other");
    expect(refKind("not a url", "deeparam.com")).toBe("other");
  });
});

describe("optedOut", () => {
  it("honours Do Not Track and Global Privacy Control", () => {
    expect(optedOut({ doNotTrack: "1" })).toBe(true);
    expect(optedOut({ globalPrivacyControl: true })).toBe(true);
    expect(optedOut({ doNotTrack: null }, { doNotTrack: "1" })).toBe(true);
    expect(optedOut({ doNotTrack: "0", globalPrivacyControl: false })).toBe(false);
    expect(optedOut({})).toBe(false);
  });
});

describe("tally", () => {
  it("adds up hits and drops anything unknown", () => {
    const t = tally({
      e: [
        ["view", "/", "search"],
        ["view", "/", "search"],
        ["view", "/champions/[alias]", "site"],
        ["download", "/tier-list", "direct"],
        ["view", "/secret", "search"],
        ["click", "/", "search"],
        ["view", "/", "evil"],
        ["view", "/"],
        "junk",
      ],
    });
    expect([...t.values()]).toEqual([
      { kind: "view", route: "/", ref: "search", n: 2 },
      { kind: "view", route: "/champions/[alias]", ref: "site", n: 1 },
      { kind: "download", route: "/tier-list", ref: "direct", n: 1 },
    ]);
    expect(tally(null).size).toBe(0);
    expect(tally({ e: "x" }).size).toBe(0);
  });
  it("caps a beacon at 40 hits", () => {
    const t = tally({ e: Array.from({ length: 100 }, () => ["view", "/", "direct"]) });
    expect(t.get("view|/|direct")?.n).toBe(40);
  });
});

describe("funnelTotals", () => {
  it("sums steps and pages within the range", () => {
    const hits = [
      { day: "2026-12-14", kind: "view", route: "/", ref: "search", n: 10 },
      { day: "2026-12-14", kind: "view", route: "/download", ref: "site", n: 4 },
      { day: "2026-12-14", kind: "download", route: "/", ref: "search", n: 2 },
      { day: "2026-11-01", kind: "view", route: "/", ref: "search", n: 99 },
    ];
    const t = funnelTotals(hits, [{ day: "2026-12-14", n: 1 }, { day: "2026-11-01", n: 5 }], "2026-11-16", "2026-12-14");
    expect(t).toMatchObject({ views: 14, downloadPage: 4, downloads: 2, sharers: 1 });
    expect(t.pages[0]).toEqual({ route: "/", views: 10, search: 10, social: 0, downloads: 2 });
  });
});

describe("before/after", () => {
  const rows = (from: string, days: number, f: (i: number) => number) => Array.from({ length: days }, (_, i) => ({ day: addDays(from, i), n: f(i) }));

  it("says not enough data until a week is counted on each side", () => {
    const s = seriesOf(rows("2026-12-14", 3, () => 5));
    expect(compare(s, "2026-12-14", "2026-12-16").status).toBe("early");
    const s2 = seriesOf(rows("2026-12-01", 10, () => 5));
    const c = compare(s2, "2026-12-08", "2026-12-10");
    expect(c).toMatchObject({ status: "early", beforeDays: 7, afterDays: 3 });
  });

  it("flags a clear drop and not noise", () => {
    // 14 days around 100, then 14 around 60
    const wobble = (i: number) => [3, -2, 1, -4, 2, 0, -1][i % 7];
    const s = seriesOf(rows("2026-11-01", 28, (i) => (i < 14 ? 100 : 60) + wobble(i)));
    const c = compare(s, "2026-11-15", "2026-11-28");
    expect(c.status).toBe("ok");
    if (c.status === "ok") {
      expect(c.drop).toBe(true);
      expect(c.after).toBeLessThan(c.before);
    }
    const flat = seriesOf(rows("2026-11-01", 28, (i) => 100 + wobble(i) * 5));
    const f = compare(flat, "2026-11-15", "2026-11-28");
    expect(f.status === "ok" && f.drop).toBe(false);
    const up = seriesOf(rows("2026-11-01", 28, (i) => (i < 14 ? 60 : 100) + wobble(i)));
    const u = compare(up, "2026-11-15", "2026-11-28");
    expect(u.status === "ok" && u.drop).toBe(false);
  });

  it("does not read days before counting started as zero", () => {
    const s = seriesOf(rows("2026-11-10", 19, () => 50));
    const c = compare(s, "2026-11-15", "2026-11-28");
    expect(c).toMatchObject({ status: "early", beforeDays: 5 });
  });

  it("adjusts for weekday so a busy weekend is not a drop", () => {
    // Weekends 3x busier; a release on a Monday (2026-11-16) whose after-window starts on weekdays.
    const weekend = (day: string) => [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
    const r = rows("2026-10-12", 49, () => 0).map(({ day }) => ({ day, n: weekend(day) ? 300 : 100 }));
    const s = seriesOf(r);
    const factors = weekdayFactors(s, "2026-11-29");
    expect(factors[0]).toBeGreaterThan(factors[1]);
    const c = compare(s, "2026-11-16", "2026-11-22");
    expect(c.status === "ok" && c.drop).toBe(false);
  });

  it("groups releases by day, newest first", () => {
    expect(
      releaseDays([
        { sha: "a", day: "2026-12-13", title: "A" },
        { sha: "b", day: "2026-12-14", title: "B" },
        { sha: "c", day: "2026-12-13", title: "C" },
      ]),
    ).toEqual([
      { day: "2026-12-14", titles: ["B"] },
      { day: "2026-12-13", titles: ["A", "C"] },
    ]);
  });
});
