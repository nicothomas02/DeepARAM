// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearReloadFlag, isOldVersion, isStaleChunk, recoverOrReport, reloadOnce } from "@/lib/recover";

describe("stale script recovery", () => {
  it("recognises errors from a version that is no longer live", () => {
    const e = (name: string, message: string) => Object.assign(new Error(message), { name });
    expect(isStaleChunk(e("ChunkLoadError", "Loading chunk 123 failed."))).toBe(true);
    expect(isStaleChunk(e("TypeError", "Failed to fetch dynamically imported module: /x.js"))).toBe(true);
    expect(isStaleChunk(e("TypeError", "Cannot read properties of undefined"))).toBe(false);
  });

  describe("reloadOnce", () => {
    beforeEach(() => {
      sessionStorage.clear();
      vi.stubGlobal("location", { reload: vi.fn() });
    });

    afterEach(() => vi.unstubAllGlobals());

    it("reloads once, then refuses again within 30 seconds so a broken page can't loop", () => {
      expect(reloadOnce()).toBe(true);
      expect(reloadOnce()).toBe(false);
      clearReloadFlag();
      expect(reloadOnce()).toBe(true);
      expect(location.reload).toHaveBeenCalledTimes(2);
    });
  });
});

describe("a tab left open across an update", () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal("location", { reload: vi.fn() });
  });
  afterEach(() => vi.unstubAllGlobals());

  const live = (build: string) => vi.stubGlobal("fetch", vi.fn(async () => Response.json({ build })));

  it("spots an older version only when both versions are known and differ", async () => {
    live("bbb");
    expect(await isOldVersion("aaa")).toBe(true);
    expect(await isOldVersion("bbb")).toBe(false);
    expect(await isOldVersion("")).toBe(false);
    live("");
    expect(await isOldVersion("aaa")).toBe(false);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    expect(await isOldVersion("aaa")).toBe(false);
  });

  it("reloads an old tab instead of reporting, and reports a real error on the live version", async () => {
    vi.stubEnv("DEEPARAM_BUILD", "aaa");
    const report = vi.fn();
    live("bbb");
    await recoverOrReport(new TypeError("l.b is not a function"), report);
    expect(location.reload).toHaveBeenCalledTimes(1);
    expect(report).not.toHaveBeenCalled();
    live("aaa");
    await recoverOrReport(new TypeError("l.b is not a function"), report);
    expect(report).toHaveBeenCalledTimes(1);
    vi.unstubAllEnvs();
  });

  it("reloads for a missing script file without reporting it", async () => {
    const report = vi.fn();
    await recoverOrReport(Object.assign(new Error("Loading chunk 1 failed."), { name: "ChunkLoadError" }), report);
    expect(location.reload).toHaveBeenCalledTimes(1);
    expect(report).not.toHaveBeenCalled();
  });
});
