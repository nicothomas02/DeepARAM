import { describe, expect, it } from "vitest";
import { lineDirection, notesMarks, patchChanges } from "@/lib/patch-changes";
import { awaitingData, type PatchSchedule } from "@/lib/patch-schedule";

// Patch day (Nico 2026-11-27): marks only. From the patch's Mayhem notes (champion modifiers), else the change tags
// frozen when the patch went live.
describe("patch-day marks", () => {
  it("reads each patch's buffed and nerfed champions, and nothing else", () => {
    const c = patchChanges();
    expect(Object.keys(c).length).toBeGreaterThan(0);
    for (const marks of Object.values(c)) for (const tag of Object.values(marks)) expect(["buff", "nerf"]).toContain(tag);
  });
  it("reads a modifier line's direction from its numbers", () => {
    expect(lineDirection("Damage Taken: 110% ⇒ 105%")).toBe(1);
    expect(lineDirection("Damage Dealt: 105% ⇒ 100%")).toBe(-1);
    expect(lineDirection("Shield Modifier: 80% ⇒ 100%")).toBe(1);
    expect(lineDirection("Tenacity: 20% ⇒ 10%")).toBe(-1);
    expect(lineDirection("Total Attack Speed Increase: 2.5% ⇒ 0%")).toBe(-1);
    expect(lineDirection("W Cooldown: 12 ⇒ 10")).toBe(0); // kit lines aren't guessed
  });
  it("marks mixed changes as neither", () => {
    expect(notesMarks([{ name: "Sivir", changes: ["Damage Dealt: 93% ⇒ 95%", "Damage Taken: 105% ⇒ 100%"] }])).toEqual({ Sivir: "buff" });
    expect(notesMarks([{ name: "Jax", changes: ["Damage Dealt: 100% ⇒ 105%", "Damage Taken: 97% ⇒ 100%"] }])).toEqual({});
    expect(notesMarks([{ name: "K'Sante", changes: ["Damage Taken: 100% ⇒ 95%"] }])).toEqual({ KSante: "buff" });
  });
  it("on 26.23 marks the champions the Mayhem notes changed, not the Summoner's Rift kit changes", () => {
    const m = patchChanges()["16.23"];
    expect(m).toMatchObject({ Brand: "buff", Ziggs: "buff", Ekko: "nerf", Gwen: "nerf", Jax: "nerf", Lux: "buff", Sivir: "buff", Yasuo: "nerf", Yone: "nerf", Zaahen: "nerf" });
    expect(m.Annie).toBeUndefined(); // a PBE kit buff with no Mayhem change
  });
  it("turns on only between a patch's release and its first data", () => {
    const s: PatchSchedule = { timeZone: "America/Los_Angeles", time: "06:30", patches: [{ patch: "26.24", date: "2026-12-09" }] };
    expect(awaitingData(s, "16.23", new Date("2026-12-08T18:00:00Z"))).toBeNull();
    expect(awaitingData(s, "16.23", new Date("2026-12-09T18:00:00Z"))?.patch).toBe("26.24");
    expect(awaitingData(s, "16.24", new Date("2026-12-09T18:00:00Z"))).toBeNull();
  });
});
