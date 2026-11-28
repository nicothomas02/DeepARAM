import rankUps from "@/data/rank-ups.json";

// Champions whose skill points buy stats instead of ability ranks (wiki: Aphelios "cannot improve his abilities via
// skill points"; the Q, W and E rank-up keys buy attack damage, attack speed and lethality). Their skill order is
// shown as those stats, not as ability keys. Data: data/wiki/kit_facts.py -> web/src/data/rank-ups.json.

const DATA = rankUps as Record<string, Record<string, string>>;

/** The stat each rank-up key buys, or null for a champion who ranks abilities. */
export function rankUpLabels(alias: string): Record<string, string> | null {
  return DATA[alias] ?? DATA[alias.replace(/^Jade_/, "")] ?? null;
}
