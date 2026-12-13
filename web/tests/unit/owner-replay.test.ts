import { describe, expect, it, vi } from "vitest";
import { assetId, isReplayFile, replayFile } from "@/lib/owner-replay";

const release = { assets: [{ id: 11, name: "app-replay.html" }, { id: 12, name: "main.txt" }, { id: 13, name: "v4.txt" }] };

describe("owner replay pass-through", () => {
  it("passes only the report's own files", () => {
    for (const ok of ["app-replay.html", "main.txt", "v0.txt", "v28.txt"]) expect(isReplayFile(ok)).toBe(true);
    for (const no of ["v.txt", "v01.txt", "../main.txt", "main.txt.gz", "deeparam-owner.msi", "v1.html", ""]) expect(isReplayFile(no)).toBe(false);
  });

  it("finds a file's asset in the release", () => {
    expect(assetId(release, "v4.txt")).toBe(13);
    expect(assetId(release, "v5.txt")).toBeNull();
    expect(assetId(null, "main.txt")).toBeNull();
  });

  it("says it isn't set up without the token, and asks nothing", async () => {
    const f = vi.fn();
    expect(await replayFile("main.txt", undefined, f)).toEqual({ ok: false, status: 503, error: "not set up" });
    expect(f).not.toHaveBeenCalled();
  });

  it("refuses other names before asking GitHub", async () => {
    const f = vi.fn();
    expect((await replayFile("secrets.txt", "t", f)).ok).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it("streams the file, following GitHub's signed link without the token", async () => {
    const calls: [string, RequestInit | undefined][] = [];
    const f = (async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      if (url.endsWith("/tags/replay-history")) return Response.json(release);
      if (url.endsWith("/assets/12")) return new Response(null, { status: 302, headers: { location: "https://objects.example/x" } });
      return new Response("H4sI");
    }) as unknown as typeof fetch;
    const r = await replayFile("main.txt", "secret-token", f);
    expect(r.ok).toBe(true);
    if (r.ok) expect(await new Response(r.body).text()).toBe("H4sI");
    expect(calls.map((c) => c[0])).toEqual([
      "https://api.github.com/repos/nicothomas02/DeepARAM-PC/releases/tags/replay-history",
      "https://api.github.com/repos/nicothomas02/DeepARAM-PC/releases/assets/12",
      "https://objects.example/x",
    ]);
    expect(JSON.stringify(calls[2][1])).not.toContain("secret-token");
  });

  it("reports a feed that doesn't answer", async () => {
    const f = (async () => new Response("no", { status: 401 })) as unknown as typeof fetch;
    expect(await replayFile("main.txt", "t", f)).toEqual({ ok: false, status: 502, error: "The replay feed didn't answer." });
  });
});
