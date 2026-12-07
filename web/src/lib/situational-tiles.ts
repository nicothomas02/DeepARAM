// The champion card's situational icons, each item once (Nico 2026-12-06: "Situational items repeated twice"). An
// augment swap and a situation could name the same item (Amumu: Thornmail with Armored Impact and against healing), so
// the grid showed one icon twice. A situation whose top pick is already a tile takes its next option that isn't; with
// none left it joins the tile that shows its item, so its words stay on that tile's hover.

/** Same item across map variants (223031 and 3031 are both Infinity Edge). */
export const baseItem = (id: number) => id % 10000;

export type SituTile<S> = { situation: S; item: number; alts: number[] };

export function situationalTiles<S>(
  swaps: { item: number }[],
  situ: { situation: S; options: { items: number[] }[] }[],
): { tiles: SituTile<S>[]; joined: Map<number, S[]> } {
  const shown = new Set(swaps.map((s) => baseItem(s.item)));
  const tiles: SituTile<S>[] = [];
  const joined = new Map<number, S[]>();
  for (const st of situ) {
    const options = st.options.map((r) => r.items[0]).filter((id): id is number => id !== undefined);
    const free = options.filter((id) => !shown.has(baseItem(id)));
    if (!free.length) {
      if (options[0] !== undefined) {
        const at = baseItem(options[0]);
        joined.set(at, [...(joined.get(at) ?? []), st.situation]);
      }
      continue;
    }
    const [item, ...rest] = free;
    shown.add(baseItem(item));
    tiles.push({ situation: st.situation, item, alts: rest.slice(0, 2) });
  }
  return { tiles, joined };
}
