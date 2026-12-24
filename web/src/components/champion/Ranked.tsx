/* eslint-disable @next/next/no-img-element -- small local icons */
import { NameWords, T, TH } from "@/components/I18n";
import type { Rated } from "@/lib/champion-page";
import WinRate from "@/components/WinRate";
import { DeepScoreInline } from "@/components/DeepScore";
import TipButton, { Mark } from "@/components/TipButton";
import TooFew from "@/components/champion/TooFew";
import { TooFewPickRate } from "@/components/champion/FewPlayers";
import { sampleLevel } from "@/lib/stats";

// Champion page building blocks: a panel with a title and row count, a header row, and ranked rows whose
// numbers sit in fixed columns (value on top, its label below). Rows past the first few hide behind a
// "Show all" button (ShowMore.tsx).

const NS = "champions";
export const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

export function Panel({
  id,
  title,
  count,
  note,
  detailed,
  children,
}: {
  id?: string;
  title: string;
  /** A number, or one that follows the open build tab (FollowBuild inline). */
  count?: React.ReactNode;
  note?: React.ReactNode;
  detailed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="cp-panel" id={id} data-detailed={detailed || undefined}>
      <header>
        <h3>
          <T ns={NS}>{title}</T>
        </h3>
        {count !== undefined && <span className="cp-count">{count}</span>}
        {note && <span className="cp-note">{note}</span>}
      </header>
      {children}
    </section>
  );
}

export function Head({
  what,
  cols = ["Win rate", "Pick rate", "Win rate boost"],
  className,
}: {
  what: string;
  cols?: string[];
  className?: string;
}) {
  return (
    <div className={className ? `cp-th ${className}` : "cp-th"} data-cols={cols.length}>
      <span>
        <T ns={NS}>Rank</T>
      </span>
      <span>
        <T ns={NS}>{what}</T>
      </span>
      {cols.map((c) => (
        <span key={c}>
          <TH ns={NS}>{c}</TH>
        </span>
      ))}
    </div>
  );
}

export function Row({
  rank,
  cols = 3,
  children,
  cells,
  className,
  pick,
  pickLabel,
}: {
  rank: number;
  cols?: number;
  children: React.ReactNode;
  cells: React.ReactNode;
  className?: string;
  /** The row the build at the top uses (its spell pair, its skill order): highlighted, with a star by its rank. */
  pick?: boolean;
  /** The star's hover and label, where "In the build" doesn't fit (the Full builds table: the card's own build). */
  pickLabel?: string;
}) {
  const cls = ["cp-row", className, pick && "cp-row-pick"].filter(Boolean).join(" ");
  return (
    <div className={cls} data-cols={cols}>
      <span className="cp-rk">
        #{rank}
        {pick && <PickMark label={pickLabel} />}
      </span>
      <div className="cp-what">{children}</div>
      {cells}
    </div>
  );
}

export function Cell({
  value,
  label,
  tone,
}: {
  value: React.ReactNode;
  label: string;
  tone?: "up" | "down";
}) {
  return (
    <div className="cp-cell">
      <b className={tone}>{value}</b>
      <small>
        <T ns={NS}>{label}</T>
      </small>
    </div>
  );
}

export const tone = (v: number) =>
  v > 0.0005 ? "up" : v < -0.0005 ? "down" : undefined;
/** A win-rate difference as signed percentage points, "+4.2". */
export const signedPts = (v: number) =>
  `${v > 0 ? "+" : ""}${(v * 100).toFixed(1)}`;
/** A win-rate difference, "+4.2 pts": written one way across the site (HowRankings.tsx explains it). */
export const signed = (v: number) => (
  <T ns="tables" v={{ n: signedPts(v) }}>
    {"{n} pts"}
  </T>
);

/** Win rate, pick rate and win rate boost for one row. */
export function RatedCells({
  r,
  lift = "Win rate boost",
  value,
}: {
  r: Rated;
  lift?: string;
  value?: number;
}) {
  const l = value ?? r.lift;
  return (
    <>
      <Cell value={<WinRate p={r.winRate} n={r.games} />} label="Win rate" />
      <Cell value={pct(r.pickRate)} label="Pick rate" />
      <Cell value={signed(l)} label={lift} tone={tone(l)} />
    </>
  );
}

/** A skill order's numbers. The orders come from the players in recorded lobbies (lib/skill-orders.ts), tens of games
 *  each, so under 10 games the win rate and its boost show "≈" (too few to tell) instead of a red or green gap. */
export function SkillCells({ r }: { r: Rated & { games?: number } }) {
  if (sampleLevel(r.games, r.winRate) !== "none") return <RatedCells r={r} />;
  return (
    <>
      <Cell value={<TooFew n={r.games ?? 0} />} label="Win rate" />
      <Cell value={<TooFewPickRate text={pct(r.pickRate)} n={r.games ?? 0} />} label="Pick rate" />
      <Cell value={<TooFew n={r.games ?? 0} />} label="Win rate boost" />
    </>
  );
}

/** The star on a table's row that the build at the top already uses (the table's row is highlighted, .cp-row-pick). */
export function PickMark({ label = "In the build" }: { label?: string }) {
  return <Mark kind="recommended" parts={[{ t: label }]} />;
}

export function ItemIcon({
  id,
  info,
  named,
}: {
  id: number;
  info: Record<number, { name: string; icon?: string }>;
  /** Adds the item's name under the icon where the quick build is full width (phones and tablets). */
  named?: boolean;
}) {
  const it = info[id];
  if (!it?.icon) return null;
  const img = (
    <img
      className="cp-icon"
      src={it.icon}
      alt={it.name}
      title={it.name}
      width={36}
      height={36}
      loading="lazy"
    />
  );
  if (!named) return img;
  return (
    <span className="cp-named">
      {img}
      <small aria-hidden="true">
        <NameWords kind="items" id={id}>
          {it.name}
        </NameWords>
      </small>
    </span>
  );
}

export function ItemName({
  id,
  info,
}: {
  id: number;
  info: Record<number, { name: string }>;
}) {
  return (
    <span className="cp-name">
      <NameWords kind="items" id={id}>
        {info[id]?.name ?? ""}
      </NameWords>
    </span>
  );
}

/** A skill order. `labels`: champions whose skill points buy stats instead of ranks (Aphelios, lib/rank-ups.ts)
 * show the stat each key buys. */
/** A max order as keys (Q › E › W). `split`: points that go into one ability before the order (Katarina: Q to 3), shown
 *  as a leading Q×3 key so a split reads at a glance wherever the order is shown. */
export function Keys({
  keys,
  labels,
  split,
}: {
  keys: string[];
  labels?: Record<string, string> | null;
  split?: { first: string; points: number } | null;
}) {
  return (
    <span className="cp-keys" title={split ? `First ${split.first} to ${split.points} points, then ${keys.join(" › ")}` : undefined}>
      {split && (
        <span>
          <b className="cp-key cp-key-split" data-k={split.first}>
            {labels?.[split.first] ? <T ns="items">{labels[split.first]}</T> : split.first}
            <small>×{split.points}</small>
          </b>
        </span>
      )}
      {keys.map((k, i) => (
        <span key={i}>
          {(i > 0 || split) && (
            <span className="cp-sep" aria-hidden="true">
              ›
            </span>
          )}
          <b className="cp-key" data-k={k}>
            {labels?.[k] ? <T ns="items">{labels[k]}</T> : k}
          </b>
        </span>
      ))}
    </span>
  );
}

type LaterRow = Rated & { items: number[]; deepScore?: number };
const SLOT_NAMES: Record<number, string> = { 4: "4th item", 5: "5th item", 6: "6th item" };

function LaterList({ rows, info }: { rows: LaterRow[]; info: Record<number, { name: string; icon?: string }> }) {
  return (
    <ol className="cp-later">
      {rows.map((r) => (
        <li key={r.items[0]}>
          <ItemIcon id={r.items[0]} info={info} named />
          <span className="cp-later-nums">
            {r.deepScore !== undefined && (
              <span>
                <DeepScoreInline value={r.deepScore} /> <small>DeepScore</small>
              </span>
            )}
            <span>
              <b>{pct(r.winRate)}</b>{" "}
              <small>
                <T ns={NS}>Win rate</T>
              </small>
            </span>
            <span>
              <b>{pct(r.pickRate)}</b>{" "}
              <small>
                <T ns={NS}>Pick rate</T>
              </small>
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** One option chip for a slot: the item named, its DeepScore, then win and pick rate on a quieter line. */
// `slot`: the DeepScore is the one for that buying slot (All items' slot filter, Nico 2026-12-12), marked "Slot N".
export function SlotChip({ r, info, inBuild, slot }: { r: LaterRow; info: Record<number, { name: string; icon?: string }>; inBuild?: boolean; slot?: number }) {
  return (
    <li className={inBuild ? "cp-slot-pick" : undefined}>
      <ItemIcon id={r.items[0]} info={info} named />
      <span className="cp-slot-nums">
        {inBuild && (
          <small className="cp-slot-tag">
            <T ns={NS}>In the build</T>
          </small>
        )}
        {r.deepScore !== undefined && (
          <span>
            <DeepScoreInline value={r.deepScore} /> <small>DeepScore</small>
            {slot !== undefined && (
              <TipButton className="cp-slot-at" parts={[{ t: "The DeepScore when it is legendary item number {n}: how its buyers did when they bought it then, close to its overall score where few games show it.", v: { n: slot } }]}>
                <T ns={NS} v={{ n: slot }}>
                  {"Slot {n}"}
                </T>
              </TipButton>
            )}
          </span>
        )}
        {Number.isFinite(r.winRate) && (
          <small>
            <T ns={NS} v={{ win: pct(r.winRate), pick: pct(r.pickRate) }}>
              {"{win} win · {pick} pick"}
            </T>
          </small>
        )}
      </span>
    </li>
  );
}

/** The items to buy after the core, each with the DeepScore that orders it, then win and pick rate (Nico,
 *  2026-11-23: core, then the rest of the items singly, above the situational ones), split into the 4th, 5th and 6th
 *  item slots when the buying order is known. With a full build on the card (inBuild), each slot row leads with the
 *  build's own pick for that slot, then the options to swap in, best DeepScore first (Nico, 2026-11-24: "make item
 *  options display more intuitive after core"). */
export function LaterItems({
  rows,
  slots,
  info,
  title = "After the core",
  inBuild = [],
  picks,
}: {
  rows: LaterRow[];
  /** `home`: the options shown in this slot (each option once, in its most common slot). */
  slots?: { slot: number; items: LaterRow[]; home?: number[] }[];
  info: Record<number, { name: string; icon?: string }>;
  /** "Other options" when the card already shows a full build with each slot's pick. */
  title?: string;
  /** The full build's picks after the core, so each slot row can show which one the build already takes. */
  inBuild?: LaterRow[];
  /** The path's own item in each slot, counted as the path reads (lib/style-path.ts slotPicks), so a slot row always
   *  leads with the item the Full build shows there. Without it, each pick goes to the slot it's most bought in. */
  picks?: Record<number, LaterRow>;
}) {
  const built = new Set([...inBuild, ...Object.values(picks ?? {})].map((r) => r.items[0]));
  const placed = new Set<number>();
  const ds = (r: LaterRow) => r.deepScore ?? -Infinity;
  const listed = (slots ?? []).filter((s) => SLOT_NAMES[s.slot]);
  const shown = picks
    ? [...listed, ...Object.keys(picks).map(Number).filter((n) => SLOT_NAMES[n] && !listed.some((s) => s.slot === n)).map((slot) => ({ slot, items: [] as LaterRow[], home: undefined }))].sort((a, b) => a.slot - b.slot)
    : listed;
  const bySlot = shown
    .map((s) => {
      // The build's pick for this slot: the path's own (picks), else the first of its picks bought in this slot.
      const pick = picks ? picks[s.slot] : inBuild.find((b) => !placed.has(b.items[0]) && s.items.some((r) => r.items[0] === b.items[0]));
      if (pick) placed.add(pick.items[0]);
      const options = s.items
        .filter((r) => !built.has(r.items[0]) && (!s.home || s.home.includes(r.items[0])))
        .sort((x, y) => ds(y) - ds(x));
      return { slot: s.slot, pick, options };
    })
    .filter((s) => s.options.length > 0 || s.pick);
  return (
    <div className="cp-best cp-best-wide cp-best-later">
      <h4>
        <T ns={NS}>{title}</T>
      </h4>
      {bySlot.length > 0 ? (
        <div className="cp-slot-rows">
          {bySlot.map((s) => (
            <div key={s.slot} className="cp-slot-row">
              <h5>
                <T ns={NS}>{SLOT_NAMES[s.slot]}</T>
              </h5>
              <ol className="cp-slot-opts">
                {s.pick && <SlotChip r={s.pick} info={info} inBuild />}
                {s.options.map((r) => (
                  <SlotChip key={r.items[0]} r={r} info={info} />
                ))}
              </ol>
            </div>
          ))}
        </div>
      ) : (
        <LaterList rows={rows} info={info} />
      )}
    </div>
  );
}
