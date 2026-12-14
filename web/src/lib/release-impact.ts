// Before/after for each site release (owner page): a metric's daily counts in the 14 days before a release day against
// the 14 days after it, adjusted for weekday (weekends are busier), and flagged when the after-mean is more than two
// standard errors below the before-mean. Days before a metric started being counted are left out, not read as zero.

export const WINDOW = 14;
export const MIN_DAYS = 7; // each side needs this many counted days, else "not enough data yet"

export type Series = { start: string | null; counts: Map<string, number> };

const DAY = 86_400_000;
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** A metric's daily series from (day, n) rows; it starts on its first row's day. */
export function seriesOf(rows: { day: string; n: number }[], start?: string | null): Series {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.day, (counts.get(r.day) ?? 0) + r.n);
  const first = [...counts.keys()].sort()[0] ?? null;
  return { start: start ?? first, counts };
}

/** The counted days in [from, to], with zero for a day with no row. `to` is the last complete day. */
export function daysIn(s: Series, from: string, to: string): { day: string; n: number }[] {
  if (!s.start) return [];
  const out: { day: string; n: number }[] = [];
  for (let d = from < s.start ? s.start : from; d <= to; d = addDays(d, 1)) out.push({ day: d, n: s.counts.get(d) ?? 0 });
  return out;
}

/** Weekday factors (Sunday first, mean 1) from the whole series; all 1 until three full weeks are counted. */
export function weekdayFactors(s: Series, lastDay: string): number[] {
  const days = s.start ? daysIn(s, s.start, lastDay) : [];
  if (days.length < 21) return Array(7).fill(1);
  const sum = Array(7).fill(0);
  const cnt = Array(7).fill(0);
  for (const { day, n } of days) {
    sum[weekday(day)] += n;
    cnt[weekday(day)]++;
  }
  const means = sum.map((v, i) => (cnt[i] ? v / cnt[i] : 0));
  const all = means.reduce((a, b) => a + b, 0) / 7;
  return all > 0 ? means.map((m) => (m > 0 ? m / all : 1)) : Array(7).fill(1);
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const variance = (xs: number[]) => {
  const m = mean(xs);
  return xs.length > 1 ? xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1) : 0;
};

export type Compare =
  | { status: "early"; beforeDays: number; afterDays: number }
  | { status: "ok"; before: number; after: number; se: number; change: number; drop: boolean; beforeDays: number; afterDays: number };

/** The release day itself counts as after. `lastDay` is the last complete day (yesterday). */
export function compare(s: Series, releaseDay: string, lastDay: string, factors = weekdayFactors(s, lastDay)): Compare {
  const adj = (xs: { day: string; n: number }[]) => xs.map(({ day, n }) => n / factors[weekday(day)]);
  const b = adj(daysIn(s, addDays(releaseDay, -WINDOW), addDays(releaseDay, -1)));
  const afterEnd = addDays(releaseDay, WINDOW - 1);
  const a = adj(daysIn(s, releaseDay, afterEnd < lastDay ? afterEnd : lastDay));
  if (b.length < MIN_DAYS || a.length < MIN_DAYS) return { status: "early", beforeDays: b.length, afterDays: a.length };
  const before = mean(b);
  const after = mean(a);
  const se = Math.sqrt(variance(b) / b.length + variance(a) / a.length);
  const change = after - before;
  const drop = change < 0 && (se > 0 ? -change > 2 * se : before > 0);
  return { status: "ok", before, after, se, change, drop, beforeDays: b.length, afterDays: a.length };
}

export type Release = { sha: string; day: string; title: string };

/** Releases grouped by UTC day, newest first: several merges on one day can't be told apart by daily counts. */
export function releaseDays(releases: Release[]): { day: string; titles: string[] }[] {
  const by = new Map<string, string[]>();
  for (const r of releases) by.set(r.day, [...(by.get(r.day) ?? []), r.title]);
  return [...by.entries()].sort((x, y) => (x[0] < y[0] ? 1 : -1)).map(([day, titles]) => ({ day, titles }));
}
