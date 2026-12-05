import { describe, expect, it } from "vitest";
import { allChampionTags, championTagData } from "@/lib/champion-tags";
import { filterOptions, rowTags } from "@/lib/item-tags";
import { itemPages } from "@/lib/item-pages";
import { FILTER_TAG_KINDS, ROW_TAG_KINDS, tagsByKind } from "@/lib/tag-info";

// Every tag a list row shows is an option in that list's "Filter by tags" fold (Nico 2026-12-05: item and champion
// rows showed tags the fold didn't offer).
describe("list rows and their tag filters", () => {
  it("Items: every row's tags are filter options", () => {
    const items = itemPages().map(({ id, tags }) => ({ id, tags }));
    const offered = new Set(filterOptions(items).flatMap((g) => g.keys));
    const missing = items.flatMap((i) => rowTags(i).filter((t) => !offered.has(t)).map((t) => `${i.id} ${t}`));
    expect(missing).toEqual([]);
    // The shop labels (the "Used for" column) are offered too, without markup.
    expect([...offered].some((k) => k === "label:Anti-Healing")).toBe(true);
    expect([...offered].filter((k) => /[<>]/.test(k))).toEqual([]);
  });

  it("Champions: every tag a row shows is a filter option", () => {
    expect(ROW_TAG_KINDS.every((k) => FILTER_TAG_KINDS.includes(k))).toBe(true);
    const { info } = championTagData();
    const kinds = tagsByKind(info);
    const offered = new Set(FILTER_TAG_KINDS.flatMap((k) => kinds[k]));
    const tags = allChampionTags(Object.keys(championTagData().tags ?? {}));
    const shown = Object.values(tags).flatMap((ts) => ts.filter((t) => info[t] && ROW_TAG_KINDS.includes(info[t].kind)));
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.filter((t) => !offered.has(t))).toEqual([]);
  });
});

describe("shop labels as plain text", () => {
  it("drops markup and leaves no angle brackets", async () => {
    const { plainLabel } = await import("@/lib/item-tags");
    expect(plainLabel("<gold>Quest: Urf's Champion</gold>")).toBe("Quest: Urf's Champion");
    expect(plainLabel("<<b>script>x")).not.toMatch(/[<>]/);
    expect(plainLabel("Anti-Healing")).toBe("Anti-Healing");
  });
});
