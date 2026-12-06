import RowLink from "@/components/RowLink";
import { Name, T } from "@/components/I18n";
import augmentNames from "@/data/augment-names.json";
import { augmentHref } from "@/lib/augments";
import type { ChampionHeadliners, ChampionUpgrades } from "@/lib/champion-upgrades";
import { Cell, Panel, signed } from "./Ranked";
import SimTag from "./SimTag";
import DeepScore from "@/components/DeepScore";
import EstMark from "@/components/EstMark";
import { Mark, type TipPart } from "@/components/TipButton";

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
// of Destiny is hybrid (lib/weapon-of-destiny.ts): the players' best by default, another item players build only where
// the simulator expects it to do clearly better against the enemy team; Pentakill keeps the real games' picks.
// `same`: the champion has build tabs; these picks are champion-wide (no split by build), and the box says so.
export function Headliners({ h, same = false }: { h: ChampionHeadliners; same?: boolean }) {
  const { destiny: d, pentakill: p } = h;
  return (
    <Panel id="headliners" title="Special augment choices" note={same ? <Mark kind="same" parts={[{ t: "Same as the main build: the stats don't split this by build." }]} /> : undefined}>
      <div className="cp-rows">
        {d && (
          <Line label="Weapon of Destiny" cells={null}>
            <div className="cp-choices">
              <Choice
                score={d.real && d.real.item.id === d.item.id ? d.real.score : undefined}
                games={d.real && d.real.item.id === d.item.id ? d.real.games : undefined}
                why={d.estimated ? [{ t: "No real games yet: the simulator's pick." }] : [{ t: "Players' best: it wins the most in real games with this augment on this champion." }]}
              >
                <DestinyItem item={d.item} />
                {d.estimated && <EstMark />}
              </Choice>
              {d.shifts.map((x) => (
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
            </div>
          </Line>
        )}
        {p && (
          <Line label="Pentakill" cells={null}>
            <div className="cp-choices">
              <Choice score={p.startScore} games={p.games} why={[{ t: "The start pick that wins the most in real games with this Headliner on this champion." }, ...(p.closeCall ? [{ t: "Close call", ns: "pentakill" }, p.closeCall] : [])]}>
                <Ability when="Start" champion={p.champion} slot={p.start} name={p.startName} icon={p.startIcon} />
              </Choice>
              <Choice score={p.level18Score} games={p.games} why={[{ t: "The level 18 pick that wins the most in real games with this Headliner on this champion." }]}>
                <Ability when="Level 18" champion={p.champion} slot={p.level18} name={p.level18Name} icon={p.level18Icon} />
              </Choice>
            </div>
          </Line>
        )}
      </div>
    </Panel>
  );
}
