import "server-only";
import { db } from "./accounts";
import augmentNames from "@/data/augment-names.json";
import { item } from "./items";

// "App vs you" on the owner's My Stats (Nico 2026-12-10, "measure the app against you"): how often the owner followed
// the app's augment, reroll and item advice, and where he didn't, whose pick the players' data backs. The private PC
// repo's After game workflow writes the card after every game (tools/after_game/advice_scorecard.py); the owner app
// sends it here signed in with the Riot client's token, like My Stats' saved games. Only the owner account reads it.
// Data: the PROFILES D1 database, one row per account.

const SCHEMA = [`CREATE TABLE IF NOT EXISTS account_advice (account TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL)`];
export const MAX_CARD = 200_000;

type Gap = [number, number];
export type Side = {
  n: number;
  followed?: number;
  follow_ci?: [number, number] | null;
  deviations?: number;
  judged: number;
  edge: { mean: number; lo: number; hi: number; n: number } | null;
  you_right: number;
  app_right: number;
  too_close: number;
};
export type Outcome = { games: number; wins: number; win_pct: number | null; win_ci: [number, number] | null; dmg_rank: number | null };
export type AugCall = { champ: string | null; game: string; pick: number; app: number; gap: Gap; min?: number | null };
export type ItemCall = { champ: string | null; game: string; bought: number; app: number; gap: Gap; min?: number | null };
export type AdviceCard = {
  updated: string;
  games: number;
  first_ms: number | null;
  last_ms: number | null;
  augments: Side;
  items: Side;
  item_order: Side;
  off_path_items: Side;
  rerolls: {
    made: number;
    marked: number;
    other_card: number;
    said_take: number;
    skipped: number;
    gain_marked: Side["edge"];
    gain_against: Side["edge"];
  };
  results: { followed_all: Outcome; deviated: Outcome };
  trend: { week: string; games: number; augs: Side; items: Side }[];
  you_right: { augs: AugCall[]; items: ItemCall[] };
  app_right: { augs: AugCall[]; items: ItemCall[] };
};
export type AdviceNames = { aug: Record<string, string>; item: Record<string, { name: string; icon?: string }> };

const KEY = /^[a-z_]{1,20}$/;
const SAFE = /^[\p{L}\p{N} '.:+\-_]{0,40}$/u;

/** Keeps only what the card is made of: numbers, booleans, nulls, short plain strings (dates, ids, champion names),
 *  small arrays and snake_case keys. Anything else (long text, markup, deep nesting) is dropped. */
function clean(v: unknown, depth = 0): unknown {
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
  if (typeof v === "string") return SAFE.test(v) ? v : undefined;
  if (depth > 5) return undefined;
  if (Array.isArray(v)) return v.slice(0, 60).map((x) => clean(x, depth + 1)).filter((x) => x !== undefined);
  if (typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>).slice(0, 40)) {
      if (!KEY.test(k)) continue;
      const c = clean(x, depth + 1);
      if (c !== undefined) out[k] = c;
    }
    return out;
  }
  return undefined;
}

/** The card as the owner app sends it, cleaned; null if it doesn't look like one. */
export function cleanAdviceCard(raw: unknown): AdviceCard | null {
  const c = clean(raw) as Partial<AdviceCard> | undefined;
  if (!c || typeof c !== "object" || typeof c.games !== "number" || !c.augments || !c.items) return null;
  if (typeof c.augments.n !== "number" || typeof c.items.n !== "number") return null;
  return c as AdviceCard;
}

async function table() {
  const d = await db();
  await d.batch(SCHEMA.map((s) => d.prepare(s)));
  return d;
}

export async function saveAdvice(account: string, card: AdviceCard) {
  const d = await table();
  await d
    .prepare(
      `INSERT INTO account_advice (account, data, updated) VALUES (?, ?, ?)
       ON CONFLICT(account) DO UPDATE SET data = excluded.data, updated = excluded.updated`,
    )
    .bind(account, JSON.stringify(card), Date.now())
    .run();
}

export async function loadAdvice(account: string): Promise<AdviceCard | null> {
  const row = await (await table()).prepare("SELECT data FROM account_advice WHERE account = ?").bind(account).first<{ data: string }>();
  try {
    return row ? (JSON.parse(row.data) as AdviceCard) : null;
  } catch {
    return null;
  }
}

/** Names and icons for the augments and items the card's lists name. */
export function adviceNames(card: AdviceCard): AdviceNames {
  const AUG = augmentNames as Record<string, string>;
  const names: AdviceNames = { aug: {}, item: {} };
  for (const side of [card.you_right, card.app_right]) {
    for (const a of side?.augs ?? []) for (const id of [a.pick, a.app]) if (AUG[String(id)]) names.aug[String(id)] = AUG[String(id)];
    for (const i of side?.items ?? []) {
      for (const id of [i.bought, i.app]) {
        const it = item(id);
        if (it) names.item[String(id)] = { name: it.name, icon: it.icon };
      }
    }
  }
  return names;
}
