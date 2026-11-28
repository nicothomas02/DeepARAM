import words from "@/data/item-keywords.json";

// The game's own shop search words for items (web/scripts/fetch_item_keywords.py): "tabi" finds Plated Steelcaps,
// "bork" Blade of the Ruined King, "anti-healing" the Grievous Wounds items. English here; the page's language comes
// from /i18n/item-keywords/<code>.json on the client (components/I18n.tsx useItemWords).

const EN = words as Record<string, string>;

/** Mayhem copies (223031) share the base item's words (3031). */
export const keywordId = (id: number | string) => {
  const n = Number(id);
  return String(n >= 220000 && n < 230000 ? n - 220000 : n);
};

/** An item's English shop search words, or none. */
export function itemWords(id: number | string): string[] {
  const w = EN[keywordId(id)];
  return w ? w.split(";") : [];
}
