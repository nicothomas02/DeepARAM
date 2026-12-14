import { describe, expect, it } from "vitest";
import { OWNER_SKINS, pickArt } from "@/lib/profile-art";

describe("owner's profile picture and banner", () => {
  const skins = { Zeri: [[40, "Winter Wonder Zeri", 1]], Yunara: [[10, "T1 Yunara", 3], [1, "Other Yunara", 1]], Irelia: [[37, "Mythmaker Irelia", 3]] } as const;
  const s = skins as unknown as Parameters<typeof pickArt>[1];

  it("uses the most played champion's icon and the skin played most (champion games times its share)", () => {
    const art = pickArt([{ alias: "Zeri", n: 70 }, { alias: "Yunara", n: 68 }, { alias: "Irelia", n: 45 }], s);
    expect(art.icon).toBe("Zeri");
    expect(art.banner).toMatchObject({ alias: "Zeri", num: 40, path: "/assets/profile/Zeri_40.webp" });
    // a champion split between two skins counts each by its share: 68 x 3/4 = 51 beats 50 on one skin
    expect(pickArt([{ alias: "Yunara", n: 68 }, { alias: "Zeri", n: 50 }], s).banner).toMatchObject({ alias: "Yunara", num: 10 });
  });

  it("skips champions with no recorded skin, and has no banner without any", () => {
    expect(pickArt([{ alias: "Katarina", n: 90 }, { alias: "Irelia", n: 10 }], s)).toMatchObject({ icon: "Katarina", banner: { alias: "Irelia" } });
    expect(pickArt([{ alias: "Katarina", n: 90 }], s).banner).toBeNull();
    expect(pickArt([], s)).toEqual({ icon: null, banner: null });
  });

  it("ships a splash for every recorded skin", async () => {
    const fs = await import("node:fs");
    for (const [alias, list] of Object.entries(OWNER_SKINS)) for (const [num] of list) expect(fs.existsSync(`public/assets/profile/${alias}_${num}.webp`), `${alias}_${num}`).toBe(true);
  });
});
