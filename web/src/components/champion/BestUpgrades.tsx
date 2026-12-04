import RowLink from "@/components/RowLink";
import { Name, T } from "@/components/I18n";
import augmentNames from "@/data/augment-names.json";
import { augmentHref } from "@/lib/augments";
import type { ChampionHeadliners, ChampionUpgrades } from "@/lib/champion-upgrades";
import { Cell, Panel, signed } from "./Ranked";
import SimTag from "./SimTag";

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
export function Headliners({ h }: { h: ChampionHeadliners }) {
  const { destiny: d, pentakill: p } = h;
  return (
    <Panel
      id="headliners"
      title="Headliners"
      note={<T ns={NS}>{"What to pick when the game's Headliner is Weapon of Destiny or Pentakill, from real games."}</T>}
    >
      <div className="cp-rows">
        {d && (
          <Line
            label="Weapon of Destiny"
            cells={
              <>
                <Cell value={d.real ? d.real.score : "–"} label="DeepScore" />
                <Cell value={d.real ? d.real.games.toLocaleString("en-US") : "–"} label="Games" />
              </>
            }
          >
            <span className="cp-quad cp-hl">
              <RowLink className="cell-link" href={`/items/${d.item.slug}`}>
                <span className="cp-pair-one">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {d.item.icon && <img className="cp-icon" src={d.item.icon} alt="" width={32} height={32} loading="lazy" />}
                  <span className="cp-name">
                    <Name kind="items" id={d.item.id}>
                      {d.item.name}
                    </Name>
                    {d.estimated && (
                      <small className="cp-upg-when">
                        {" "}
                        <T ns="destiny">estimated</T>
                      </small>
                    )}
                  </span>
                </span>
              </RowLink>
              {d.shifts.length > 0 && (
                <small className="cp-hl-more">
                  <T ns="destiny">Vs enemy team</T>
                  {d.shifts.map((x) => (
                    <span key={x.when}>
                      {" · "}
                      <T ns="destiny">{x.when}</T>
                      {": "}
                      <RowLink className="cell-link" href={`/items/${x.item.slug}`}>
                        <Name kind="items" id={x.item.id}>
                          {x.item.name}
                        </Name>
                      </RowLink>
                    </span>
                  ))}
                </small>
              )}
            </span>
          </Line>
        )}
        {p && (
          <Line
            label="Pentakill"
            cells={
              <>
                <Cell value={p.startScore} label="DeepScore" />
                <Cell value={p.games.toLocaleString("en-US")} label="Games" />
              </>
            }
          >
            <span className="cp-quad">
              <Ability when="Start" champion={p.champion} slot={p.start} name={p.startName} icon={p.startIcon} />
              <Ability when="Level 18" champion={p.champion} slot={p.level18} name={p.level18Name} icon={p.level18Icon} />
              {p.closeCall && (
                <small className="cp-hl-more">
                  <T ns="pentakill">Close call</T>
                  {": "}
                  {p.closeCall}
                </small>
              )}
            </span>
          </Line>
        )}
      </div>
    </Panel>
  );
}
