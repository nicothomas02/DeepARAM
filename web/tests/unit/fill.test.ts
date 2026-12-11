import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readRepoJson } from "@/lib/repo-data";
import { fillGames, fillSpells, flashFirst, spell, starterPair } from "@/lib/fill";

// The temporary spells and game counts fill (data/fill/README.md).
describe("starterPair (spells a new account has before Flash unlocks, client summonerLevel)", () => {
  it.each([[[6, 21]], [[6, 7]], [[7, 21]]])("%j is a new-account pair", (ids) => expect(starterPair(ids)).toBe(true));
  it.each([[[4, 32]], [[4, 6]], [[1, 4]], [[6, 32]], [[6, 14]], [[13, 32]]])("%j is not", (ids) => expect(starterPair(ids)).toBe(false));
});

// Nico 2026-12-04: Zeri's pair read Cleanse then Flash. Flash leads any pair it's in; other pairs keep their order.
describe("flashFirst", () => {
  it.each([
    [[1, 4], [4, 1]],
    [[4, 1], [4, 1]],
    [[6, 32], [6, 32]],
    [[32, 6], [32, 6]],
  ])("%j shows as %j", (ids, want) => expect(flashFirst(ids)).toEqual(want));
  it("every champion's spell pairs show Flash first", () => {
    for (const alias of ["Zeri", "Ahri", "Yasuo"])
      for (const r of fillSpells(alias, 0.5)) {
        const i = r.spells.findIndex((s) => s.id === 4);
        expect(i <= 0).toBe(true);
      }
  });
});

describe("fill", () => {
  const on = readRepoJson<{ enabled?: boolean }>("data/fill/config.json")?.enabled === true;

  it.skipIf(on)("shows nothing while switched off", () => {
    expect(fillGames()).toBeNull();
    expect(fillSpells("aatrox", 0.5)).toEqual([]);
  });

  // Patch day (Nico 2026-12-11, 16.24): the app's champion select showed no spells while the file was AramHex's
  // last patch. The carried patch's table stands until AramHex publishes the new one.
  it.skipIf(!on)("every champion has spell pairs, also while the last patch's table is carried", () => {
    for (const alias of ["Aatrox", "Ahri", "Yasuo"]) expect(fillSpells(alias, 0.5).length).toBeGreaterThan(0);
  });

  it.each([1, 3, 4, 6, 7, 13, 14, 21, 32])("Mayhem spell %i has a name and a shipped icon", (id) => {
    const s = spell(id);
    expect(s?.name).toBeTruthy();
    expect(existsSync(join(process.cwd(), "public", s!.icon))).toBe(true);
  });
});
