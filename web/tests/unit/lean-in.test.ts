import { describe, expect, it } from "vitest";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import { plan, itemId, type Kinds, type OverlayChamp, type Picks, type Fit } from "@/lib/engine/build-engine";
import { feed } from "./feed";

// Nico 2026-11-30: lean into an augment's build unless it is clearly worse (4+ win-rate points below the champion's
// best-winning usual build, or a simulator loss over 30% where the real games can't tell), and an augment's item must
// be one the champion's own players build or one of its own builds holds.
describe("lean-in builds and augment items", () => {
  it("switches where the lean-in holds, not where it is clearly worse", async () => {
    const champs = ((await feed(overlayGET)) as { champions: OverlayChamp[] }).champions;
    const k = (await feed(kindsGET)) as Kinds, picks = (await feed(picksGET)) as Picks, fit = (await feed(fitGET)) as Fit;
    const run = (id: string, taken: number[]) => plan({ champ: champs.find((c) => c.id === id)!, kinds: k, picks, fit,
      game: { champ: id, items: [], gold: 1500, t: 540, level: 9, dead: true, allies: [], enemies: [] } as never, taken });
    const path = (id: string, taken: number[]) => run(id, taken).path.map((x) => itemId(x.icon) % 10000);
    // Heavy Hitter: the lean-in holds (1.5 points below, simulator +2%), but it isn't a type converter, so alone it waits
    // for a second signal (nicheIntent, Nico 2026-11-30)
    expect(run("Amumu", [1181]).switched).toBeNull();
    expect(run("Ashe", [1205]).switched).toBeNull(); // ADAPt: simulator -65%
    expect(run("Senna", [1047]).switched).toBeNull(); // It's Critical: 8.6 points below enchanter
    // escAPADe on Qiyana clearly wins more in real games (AP +7.3 pts over her escAPADe holders, z 18) though the
    // simulator scores her AP switch -11.8%: Nico's card (2026-12-07, converterRealFlip: "Follow real games (switch)")
    expect(run("Qiyana", [1206]).switched).toBeTruthy();
    expect(run("Diana", [1205]).switched).toBeTruthy(); // ADAPt: the simulator scores her AD switch +19.6%
    // First-Aid Kit's Ardent Censer and Moonstone: not on Diana (her players don't build them), still on Annie (her own
    // enchanter build holds them)
    expect(path("Diana", [1037])).not.toContain(3504);
    expect(path("Annie", [1037])).toContain(6617);
  }, 180_000); // ~45 s on main CI since the 16.24 data, ~62 s on a slow runner (2026-12-15)
});
