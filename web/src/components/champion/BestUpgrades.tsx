import RowLink from "@/components/RowLink";
import { Name, T } from "@/components/I18n";
import augmentNames from "@/data/augment-names.json";
import { augmentHref } from "@/lib/augments";
import type { ChampionHeadliners, ChampionUpgrades } from "@/lib/champion-upgrades";
import { Cell, Panel, signed } from "./Ranked";
import SimTag from "./SimTag";
import DeepScore from "@/components/DeepScore";
import EstMark from "@/components/EstMark";
import TipButton, { Mark, type TipPart } from "@/components/TipButton";
import type { EmpowerOption, PentakillRow } from "@/lib/pentakill";
import type { DestinyChampionRow } from "@/lib/weapon-of-destiny";
import ChoiceToggle from "./ChoiceToggle";

// A champion page's "Best upgrades" panel (lib/champion-upgrades.ts): the best 4 augments together, labelled
// simulated and estimated; and its "Headliners" panel: the Weapon of Destiny item and the Pentakill Empowers from
// real games, the same picks as the Tier List's Headliners tab.

const NS = "champions";
const AUG_NAMES = augmentNames as Record<string, string>;
const SIM_TITLE = "Simulated: one of these augments has no real games yet, so only simulated fights put it in the set.";

function Line({ label, tag, children, cells }: { label: string; tag?: React.ReactNode; children: React.ReactNode; cells: React.ReactNode }) {
  return (
    <div className="cp-upg">
      <small className="cp-upg-label">
        <T ns={NS}>{label}</T>
        {tag}
      </small>
      <div className="cp-what">{children}</div>
      {cells}
    </div>
  );
}

function Ability({ when, champion, slot, name, icon }: { when: string; champion: string; slot: string; name: string; icon: string }) {
  return (
    <span className="cp-pair-one">
      <small className="cp-upg-when">
        <T ns="pentakill">{when}</T>
      </small>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {icon && <img className="cp-icon" src={icon} alt="" width={32} height={32} loading="lazy" />}
      <span className="cp-name">
        {slot}
        {name && (
          <>
            {" · "}
            <Name kind="abilities" id={`${champion}.${slot}`}>
              {name}
            </Name>
          </>
        )}
      </span>
    </span>
  );
}

export default function BestUpgrades({ u }: { u: ChampionUpgrades }) {
  return (
    <Panel
      id="upgrades"
      title="Best upgrades"
      note={
        <T ns={NS}>
          {
            "Simulated and estimated. The best 4 augments count how well they work together, not just each one alone."
          }
        </T>
      }
    >
      <div className="cp-rows">
        {u.augments && (
          <Line
            label="Best 4 augments together"
            tag={u.augments.simulated && <SimTag title={SIM_TITLE} />}
            cells={
              <>
                <Cell value={signed(u.augments.boost)} label="Est. boost" tone={u.augments.boost > 0 ? "up" : undefined} />
                <Cell value={signed(u.augments.synergy)} label="Synergy" />
              </>
            }
          >
            <span className="cp-quad">
              {u.augments.ids.map((id) => {
                const href = augmentHref(id);
                const one = (
                  <span className="cp-pair-one">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img className="cp-icon round" src={`/icons/augments/${id}.webp`} alt="" width={32} height={32} loading="lazy" />
                    <span className="cp-name">
                      <Name kind="augments" id={id}>
                        {AUG_NAMES[id] ?? ""}
                      </Name>
                    </span>
                  </span>
                );
                return href ? (
                  <RowLink key={id} className="cell-link" href={href}>
                    {one}
                  </RowLink>
                ) : (
                  <span key={id}>{one}</span>
                );
              })}
            </span>
          </Line>
        )}
      </div>
    </Panel>
  );
}

/** The Headliner picks, near the top of every champion page so they're easy to find in a Headliner game. */
/** One pick in the Special augment choices box: what to take, its DeepScore and games, and why it's the pick (on hover,
 *  focus or tap). */
function Choice({ children, score, games, why }: { children: React.ReactNode; score?: number; games?: number; why: TipPart[] }) {
  return (
    <div className="cp-choice">
      <span className="cp-choice-what">{children}</span>
      {score !== undefined ? <DeepScore value={score} static /> : <b className="cp-choice-none">–</b>}
      <small className="cp-choice-games">{games !== undefined ? <T ns="tier-list" v={{ n: games.toLocaleString("en-US") }}>{"{n} games"}</T> : null}</small>
      <Mark kind="why" parts={why} />
    </div>
  );
}

function DestinyItem({ item }: { item: { id: number; slug: string; name: string; icon: string } }) {
  return (
    <RowLink className="cell-link" href={`/items/${item.slug}`}>
      <span className="cp-pair-one">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {item.icon && <img className="cp-icon" src={item.icon} alt="" width={32} height={32} loading="lazy" />}
        <span className="cp-name">
          <Name kind="items" id={item.id}>
            {item.name}
          </Name>
        </span>
      </span>
    </RowLink>
  );
}

// The Weapon of Destiny and Pentakill picks (Nico 2026-12-05: "Special augment choices"): each option with its DeepScore
// (the pick's own score from real Headliner games, never an augment win rate), its games, and why it's the pick. Weapon
// of Destiny is hybrid (lib/weapon-of-destiny.ts): the best by DeepScore from real games by default, another item
// players build only where the simulator expects it to do clearly better against the enemy team; Pentakill keeps the
// real games' picks. A DeepScore | Most popular switch (Nico 2026-12-06) shows the best by DeepScore (default) or
// what most players pick, with the other options in a compact row under each pick, sorted the same way, their
// details on hover, focus or tap.
// `same`: the champion has build tabs; these picks are champion-wide (no split by build), and the box says so.
// `follow`: a line said while another build tab is open (FollowBuild SameForEveryBuild).
export function Headliners({ h, same = false, follow }: { h: ChampionHeadliners; same?: boolean; follow?: React.ReactNode }) {
  const { destiny: d, pentakill: p } = h;
  const toggle = (d?.options.length ?? 0) > 1 || (p?.startOptions.length ?? 0) > 1;
  const rows = (pop: boolean) => (
    <div className="cp-rows">
      {d && <DestinyLine d={d} pop={pop} />}
      {p && <PentakillLine p={p} pop={pop} />}
    </div>
  );
  return (
    <Panel id="headliners" title="Special augment choices" note={same ? <Mark kind="same" parts={[{ t: "Same as the main build: the stats don't split this by build." }]} /> : undefined}>
      {follow}
      {toggle ? <ChoiceToggle deep={rows(false)} popular={rows(true)} /> : rows(false)}
    </Panel>
  );
}

const POPULAR_WHY: TipPart = { t: "What most players pick." };
const byGames = <T extends { games: number }>(list: T[]) => [...list].sort((a, b) => b.games - a.games);

function DestinyLine({ d, pop }: { d: DestinyChampionRow; pop: boolean }) {
  // Most popular: the item most players make the Weapon (no enemy-team switches, which are weighed from the best).
  const popular = pop ? byGames(d.options)[0] : undefined;
  const item = popular?.item ?? d.item;
  const own = d.options.find((o) => o.item.id === item.id);
  // Items already shown as an enemy-team switch aren't repeated.
  const shown = new Set([item.id, ...(popular ? [] : d.shifts.map((x) => x.item.id))]);
  const others = (pop ? byGames(d.options) : d.options).filter((o) => !shown.has(o.item.id));
  return (
    <Line label="Weapon of Destiny" cells={null}>
      <div className="cp-choices">
        <Choice
          score={own?.score}
          games={own?.games}
          why={popular ? [POPULAR_WHY] : d.estimated ? [{ t: "No real games yet: the simulator's pick." }] : [{ t: "Best by DeepScore: it wins the most above the champion's usual in real games with this augment, among items with enough games." }]}
        >
          <DestinyItem item={item} />
          {!popular && d.estimated && <EstMark />}
        </Choice>
        {!popular &&
          d.shifts.map((x) => (
            <Choice
              key={x.when}
              score={x.real?.score}
              games={x.real?.games}
              why={[{ t: "Vs enemy team", ns: "destiny" }, { t: x.when, ns: "destiny" }, { t: "The simulator expects it to do clearly better here, and players build it too." }]}
            >
              <small className="cp-upg-when">
                <T ns="destiny">{x.when}</T>
              </small>
              <DestinyItem item={x.item} />
            </Choice>
          ))}
        <Others list={others.map((o) => ({ key: String(o.item.id), icon: o.item.icon, name: { item: o.item.id, en: o.item.name }, label: <Name kind="items" id={o.item.id}>{o.item.name}</Name>, score: o.score, games: o.games, share: o.share, lead: o.lead }))} />
      </div>
    </Line>
  );
}

function PentakillLine({ p, pop }: { p: PentakillRow; pop: boolean }) {
  const startList = pop ? byGames(p.startOptions) : p.startOptions;
  const start = pop ? startList[0] : p.startOptions.find((o) => o.slot === p.start);
  const startSlot = start?.slot ?? p.start;
  const laterList = (pop ? byGames(p.level18Options) : p.level18Options).filter((o) => o.slot !== startSlot);
  const later = pop ? laterList[0] : p.level18Options.find((o) => o.slot === p.level18);
  const laterSlot = later?.slot ?? p.level18;
  const other = (o: EmpowerOption) => ({ key: o.slot, icon: o.icon, name: { ability: `${p.champion}.${o.slot}`, en: o.name ? `${o.slot} · ${o.name}` : o.slot }, label: o.slot, score: o.score, games: o.games, share: o.share, lead: o.lead });
  return (
    <Line label="Pentakill" cells={null}>
      <div className="cp-choices">
        <Choice
          score={start?.score ?? p.startScore}
          games={start?.games ?? p.games}
          why={pop ? [POPULAR_WHY] : [{ t: "The start pick that wins the most in real games with this Headliner on this champion." }, ...(p.closeCall ? [{ t: "Close call", ns: "pentakill" }, p.closeCall] : [])]}
        >
          <Ability when="Start" champion={p.champion} slot={startSlot} name={start?.name ?? p.startName} icon={start?.icon ?? p.startIcon} />
        </Choice>
        <Others list={startList.filter((o) => o.slot !== startSlot).map(other)} />
        <Choice
          score={later?.score ?? p.level18Score}
          games={later?.games ?? p.games}
          why={pop ? [POPULAR_WHY] : [{ t: "The level 18 pick that wins the most in real games with this Headliner on this champion." }]}
        >
          <Ability when="Level 18" champion={p.champion} slot={laterSlot} name={later?.name ?? p.level18Name} icon={later?.icon ?? p.level18Icon} />
        </Choice>
        <Others list={laterList.filter((o) => o.slot !== laterSlot).map(other)} />
      </div>
    </Line>
  );
}

// label: the option's short name (an ability's key, an item's name), shown on phones only (site review 2026-12-12: a
// row of bare rings read as numbers with no names).
type Other = { key: string; icon: string; name: TipPart; label: React.ReactNode; score: number; games: number; share: number; lead: boolean };

/** The other options under a pick, in the view's order: icon and DeepScore ring, the rest on hover, focus or tap. A score
 *  under 10 shows its tier letter, dimmed, its number on hover (a "2" or a "0" read as broken data). */
function Others({ list }: { list: Other[] }) {
  if (!list.length) return null;
  return (
    <div className="cp-choice-others">
      <small className="cp-upg-when">
        <T ns={NS}>Others</T>
      </small>
      {list.map((o) => (
        <TipButton
          key={o.key}
          className={["cp-other", !o.lead && "cp-other-few", Math.round(o.score) < 10 && "cp-other-low"].filter(Boolean).join(" ")}
          parts={[
            o.name,
            { t: "DeepScore {n}", ns: "champions", v: { n: o.score } },
            { t: "{n} games", ns: "champions", v: { n: o.games.toLocaleString("en-US") } },
            { t: "{pct} of players", ns: "champions", v: { pct: `${Math.round(o.share * 100)}%` } },
            ...(o.lead ? [] : [{ t: "Too few games to be the pick yet." }]),
          ]}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {o.icon && <img className="cp-icon" src={o.icon} alt="" width={24} height={24} loading="lazy" />}
          <span className="cp-other-label" aria-hidden="true">
            {o.label}
          </span>
          <DeepScore value={o.score} static floor={10} />
        </TipButton>
      ))}
    </div>
  );
}
