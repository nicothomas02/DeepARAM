import labelData from "@/data/item-labels.json";

// Item tags (/items and each item page): the in-game shop's class filters, then plain-language groups of
// the shop's own categories, in five colour families. An item has a tag when the shop lists any of its
// categories for it; class tags come in as "class:<name>" (lib/items.ts itemClasses).

export type ItemTag = { key: string; label: string; group: "class" | "attack" | "magic" | "defense" | "utility"; cats: string[] };

const CLASS_TAGS: [string, string][] = [
  ["fighter", "Fighter"],
  ["marksman", "Marksman"],
  ["assassin", "Assassin"],
  ["mage", "Mage"],
  ["tank", "Tank"],
  ["support", "Support"],
];

export const ITEM_TAGS: ItemTag[] = [
  ...CLASS_TAGS.map(([key, label]): ItemTag => ({ key, label, group: "class", cats: [`class:${key}`] })),
  { key: "ad", label: "Attack damage", group: "attack", cats: ["Damage"] },
  { key: "crit", label: "Crit", group: "attack", cats: ["CriticalStrike"] },
  { key: "as", label: "Attack speed", group: "attack", cats: ["AttackSpeed"] },
  { key: "onhit", label: "On-hit", group: "attack", cats: ["OnHit"] },
  { key: "armorpen", label: "Armor pen", group: "attack", cats: ["ArmorPenetration"] },
  { key: "lifesteal", label: "Life steal", group: "attack", cats: ["LifeSteal"] },
  { key: "ap", label: "Ability power", group: "magic", cats: ["SpellDamage"] },
  { key: "magicpen", label: "Magic pen", group: "magic", cats: ["MagicPenetration"] },
  { key: "mana", label: "Mana", group: "magic", cats: ["Mana", "ManaRegen"] },
  { key: "omnivamp", label: "Omnivamp", group: "magic", cats: ["SpellVamp"] },
  { key: "health", label: "Health", group: "defense", cats: ["Health", "HealthRegen"] },
  { key: "armor", label: "Armor", group: "defense", cats: ["Armor"] },
  { key: "mr", label: "Magic resist", group: "defense", cats: ["SpellBlock", "MagicResist"] },
  { key: "tenacity", label: "Tenacity", group: "defense", cats: ["Tenacity"] },
  { key: "haste", label: "Ability haste", group: "utility", cats: ["AbilityHaste", "CooldownReduction"] },
  { key: "speed", label: "Move speed", group: "utility", cats: ["NonbootsMovement"] },
  { key: "boots", label: "Boots", group: "utility", cats: ["Boots"] },
  { key: "active", label: "Active", group: "utility", cats: ["Active"] },
  { key: "slow", label: "Slows", group: "utility", cats: ["Slow"] },
  { key: "aura", label: "Aura", group: "utility", cats: ["Aura"] },
];

export const TAG_GROUPS = [
  ["class", "Class"],
  ["attack", "Attack"],
  ["magic", "Magic"],
  ["defense", "Defense"],
  ["utility", "Utility"],
] as const;

const BY_KEY = new Map(ITEM_TAGS.map((t) => [t.key, t]));
export const itemTag = (key: string) => BY_KEY.get(key);

/** Tag keys for an item's shop categories, in ITEM_TAGS order. */
export const tagsFor = (cats: string[] = []) => ITEM_TAGS.filter((t) => t.cats.some((c) => cats.includes(c))).map((t) => t.key);

// The shop's own short label for an item ("Anti-Healing") shows on each Items row, so it is a filter option too: the
// tags a row shows and the "Filter by tags" options come from rowTags alone (Nico 2026-12-05: rows showed tags the
// fold didn't offer).
const LABELS = (labelData as unknown as { labels: Record<string, string> }).labels;
export const LABEL_TAG = "label:";
const baseId = (id: number) => (id >= 220000 && id < 230000 ? id - 220000 : id);
/** The shop's English label for an item, markup removed ("<gold>Quest: Urf's Champion</gold>"), or "". */
export const shopLabel = (id: number) => plainLabel(LABELS[String(baseId(id))] ?? "");
/** A shop label as plain text: the shop's markup ("<gold>…</gold>") becomes spaces, and no "<" or ">" is left. */
export function plainLabel(text: string) {
  return text.replace(/[<>]/g, (c) => (c === "<" ? "\u0000" : "\u0001")).replace(/\u0000[^\u0001]*\u0001/g, " ").replace(/[\u0000\u0001]/g, "").replace(/\s+/g, " ").trim();
}
/** Every tag an item row shows or filters by: its shop categories (ITEM_TAGS keys), then its shop label. */
export const rowTags = (item: { id: number; tags: string[] }) => {
  const l = shopLabel(item.id);
  return l ? [...item.tags, LABEL_TAG + l] : item.tags;
};
/** A ?itag= value the Items tab understands. */
export const isFilterTag = (key: string) => !!itemTag(key) || (key.startsWith(LABEL_TAG) && key.length > LABEL_TAG.length);
/** The "Filter by tags" options for a list: each group's tags some item has, shop labels most common first. */
export function filterOptions(items: { id: number; tags: string[] }[]) {
  const all = items.map(rowTags);
  const has = (k: string) => all.some((t) => t.includes(k));
  const groups = TAG_GROUPS.map(([group]) => ({ group: group as string, keys: ITEM_TAGS.filter((t) => t.group === group && has(t.key)).map((t) => t.key) }));
  const n = new Map<string, number>();
  for (const t of all) for (const k of t) if (k.startsWith(LABEL_TAG)) n.set(k, (n.get(k) ?? 0) + 1);
  groups.push({ group: "label", keys: [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k) });
  return groups;
}
