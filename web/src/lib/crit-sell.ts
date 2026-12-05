// Which crit item to sell first past 100% crit (Nico 2026-12-04: "for crit champs could we add a small indicator that
// shows priority of their crit items, to know which to sell if overcapped"). From the simulator
// (research/crit-overcap/crit_sell_order.py): each crit item the champion may hold, swapped for its usual non-crit
// picks with It's Critical; the one whose swap gains most is sold first. Shown as a small number on the item: on the
// champion page's build card, in the desktop app (owned items, once you're past 100%) and on the in-game overlay.
import data from "@/data/crit-sell-order.json";

const ORDER = (data as { champions: Record<string, number[]> }).champions;

/** The champion's crit items, sell first to keep last (item ids without the Mayhem prefix); [] when it has under two. */
export function critSellOrder(champion: string): number[] {
  return ORDER[champion] ?? [];
}

/** Sell order among the given items: item id (as given) -> 1 for the one to sell first. Only the ranked crit items
 *  among them, and only when there are two or more. */
export function critSellRanks(champion: string, ids: number[]): Map<number, number> {
  const order = critSellOrder(champion);
  const here = ids.filter((id, i) => order.includes(id % 10000) && ids.findIndex((x) => x % 10000 === id % 10000) === i);
  const out = new Map<number, number>();
  if (here.length < 2) return out;
  here.sort((a, b) => order.indexOf(a % 10000) - order.indexOf(b % 10000)).forEach((id, n) => out.set(id, n + 1));
  return out;
}
