import "server-only";
import championIds from "@/data/champion-ids.json";
import augmentNames from "@/data/augment-names.json";
import { augmentHref } from "./augments";
import { champName } from "./highlights";
import { item } from "./items";
import { itemPages } from "./item-pages";
import { readRepoJson } from "./repo-data";

// The Kitchen's Traps and Bug finder tabs (/kitchen?tab=traps, ?tab=bug-finder): builds that work on paper but
// may not in the game. data/checks/findings.py finds them; data/checks/curated.json records what happened when
// one was tried in game.

export type CheckKind = "loop" | "gap" | "sim" | "wasted";
export type CheckStatus = "trap" | "to_test" | "confirmed";

type Raw = {
  id: string;
  kind: CheckKind;
  status: CheckStatus;
  title: string;
  champions: string[];
  augments: number[];
  items: number[];
  theory: string;
  practice?: string;
  test?: string;
};
type Data = { patch: string; built: string; traps: Raw[]; bugs: Raw[] };

export type Named = { id: string; name: string; icon: string; href: string | null };
export type Finding = {
  id: string;
  kind: CheckKind;
  status: CheckStatus;
  title: string;
  champions: Named[];
  augments: Named[];
  items: Named[];
  theory: string;
  /** Traps: what happens in real games. */
  practice: string | null;
  /** Bug finder: how to try it in game. */
  test: string | null;
  /** A merged card's per-champion line (champion alias -> its own "In game" text), shown on the champion's icon. */
  perChampion?: Record<string, string>;
};
export type Checks = { patch: string; traps: Finding[]; bugs: Finding[] };

const IDS = championIds as Record<string, number>;
const ALIAS = new Map(Object.keys(IDS).map((a) => [a.toLowerCase(), a]));
const AUGMENTS = augmentNames as Record<string, string>;

function champion(id: string): Named {
  const alias = ALIAS.get(id.toLowerCase()) ?? id;
  return { id: alias, name: champName(alias), icon: `/icons/champions/${alias}.webp`, href: alias in IDS ? `/champions/${alias}` : null };
}

function augment(id: number): Named {
  return { id: String(id), name: AUGMENTS[String(id)] ?? String(id), icon: `/icons/augments/${id}.webp`, href: augmentHref(id) };
}

function anItem(id: number): Named {
  const i = item(id);
  const page = itemPages().find((p) => p.id === id);
  return { id: String(id), name: i?.name ?? String(id), icon: i?.icon ?? "", href: page ? `/items/${page.slug}` : null };
}

function shape(f: Raw): Finding {
  return {
    id: f.id,
    kind: f.kind,
    status: f.status,
    title: f.title,
    champions: f.champions.map(champion),
    augments: f.augments.map(augment),
    items: f.items.map(anItem),
    theory: f.theory,
    practice: f.practice ?? null,
    test: f.test ?? null,
  };
}

let cache: Checks | null = null;

export function checks(): Checks {
  if (cache) return cache;
  const data = readRepoJson<Data>("data/checks/findings.json");
  cache = { patch: data?.patch ?? "", traps: mergeSimTraps((data?.traps ?? []).map(shape)), bugs: (data?.bugs ?? []).map(shape) };
  return cache;
}

/** The same simulator trap on several champions (Berserker's Greaves on Draven, Kayle, Master Yi and Yunara) becomes
 *  one card with every champion's icon; each champion's own real-game line shows on its icon (2026-12-05 site sweep:
 *  four near-identical cards). Other kinds stay one card each. */
export function mergeSimTraps(list: Finding[]): Finding[] {
  const key = (f: Finding) => (f.kind === "sim" && f.champions.length === 1 ? `${f.status}|${f.items.map((i) => i.id).join()}|${f.augments.map((a) => a.id).join()}` : null);
  const groups = new Map<string, Finding[]>();
  for (const f of list) {
    const k = key(f);
    if (k) groups.set(k, [...(groups.get(k) ?? []), f]);
  }
  const out: Finding[] = [];
  const done = new Set<string>();
  for (const f of list) {
    const k = key(f);
    const g = k ? groups.get(k)! : [f];
    if (g.length < 2) {
      out.push(f);
      continue;
    }
    if (done.has(k!)) continue;
    done.add(k!);
    const what = [...g[0].items, ...g[0].augments].map((x) => x.name).join(" + ");
    const points = g.map((x) => /([\d.]+) points/.exec(x.practice ?? "")?.[1]).filter((x): x is string => !!x).map(Number);
    const lo = Math.min(...points), hi = Math.max(...points);
    out.push({
      ...g[0],
      id: `${g[0].id}-and-${g.length - 1}`,
      title: `${what} on ${g.length} champions`,
      champions: g.flatMap((x) => x.champions),
      theory: `The Simulator puts ${what} in these champions' best builds: in a fight it adds more than the items it beats.`,
      practice: points.length === g.length ? `In real games, their builds with ${what} win ${lo === hi ? lo.toFixed(1) : `${lo.toFixed(1)} to ${hi.toFixed(1)}`} points less often than their builds without it.` : g[0].practice,
      perChampion: Object.fromEntries(g.map((x) => [x.champions[0].id, x.practice ?? ""])),
    });
  }
  return out;
}

// The Kitchen's "Myth or Real?" tab: player claims checked against real games (data/checks/myths.py).
export type MythVerdict = "real" | "small" | "myth" | "unclear";
export type Myth = {
  id: string;
  claim: string;
  verdict: MythVerdict;
  games: number;
  /** Win-rate points and their 95% range; null where the site shows no augment win rates (lib/augment-policy.ts). */
  points: { value: number; low: number; high: number } | null;
  champions: Named[];
  augments: Named[];
  items: Named[];
  patch: string;
};
type RawMyth = {
  id: string;
  claim: string;
  kind: string;
  verdict: MythVerdict;
  games: number;
  points: number;
  low: number;
  high: number;
  champions?: string[];
  augments?: (string | null)[];
  items?: number[];
  patch: string;
};
// Augment claims are augment win rates, which only the owner sees; so are Weapon of Destiny item claims (win rates of
// the augment's holders by item). Item claims show their points like the Traps tab.
const AUGMENT_KINDS = new Set(["augment_group", "augment_on", "augment_vs", "augment_shift", "destiny_vs"]);

export function myths(showAugmentPoints: boolean): Myth[] {
  const data = readRepoJson<{ myths: RawMyth[] }>("data/checks/myths.json");
  return (data?.myths ?? []).map((m) => ({
    id: m.id,
    claim: m.claim,
    verdict: m.verdict,
    games: m.games,
    points: AUGMENT_KINDS.has(m.kind) && !showAugmentPoints ? null : { value: m.points, low: m.low, high: m.high },
    champions: (m.champions ?? []).map(champion),
    augments: (m.augments ?? []).filter((a): a is string => !!a).map((a) => augment(Number(a))),
    items: (m.items ?? []).map(anItem).filter((i) => i.icon),
    patch: m.patch,
  }));
}
