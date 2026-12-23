import championNames from "@/data/champion-names.json";
import championNicknames from "@/data/champion-nicknames.json";
import { foldName } from "@/lib/fold";

// Which champion a table search names in full: "Kai'Sa", "kaisa", "Wukong", "MonkeyKing", a nickname ("mf",
// data/champion-nicknames.json) or the name in the page's language. Tables use it to find a champion typed by
// nickname, and to say "Kai'Sa isn't on this list" instead of "Check the spelling" when the name is right but the
// list doesn't have them.

const NAMES = championNames as Record<string, string>;
const NICKNAMES = championNicknames as Record<string, string[]>;

/** The champion id the query names exactly (letter case, accents, spaces and punctuation ignored), else null.
 *  `local` gives a champion's name in the page's language. */
export function championForQuery(q: string, local?: (id: string, en: string) => string): string | null {
  const want = foldName(q);
  // Any length: some names in other languages are one character (zh-TW Gwen 關, Shen 慎).
  if (!want) return null;
  for (const [id, en] of Object.entries(NAMES)) {
    if (foldName(id) === want || foldName(en) === want) return id;
    if (local && foldName(local(id, en)) === want) return id;
    if (NICKNAMES[id]?.some((n) => foldName(n) === want)) return id;
  }
  return null;
}

/** A champion's English name, for a message that names them. */
export const championName = (id: string) => NAMES[id] ?? id;
