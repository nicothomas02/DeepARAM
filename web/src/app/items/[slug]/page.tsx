import type { Metadata } from "next";
import EstMark from "@/components/EstMark";
import { Breadcrumbs } from "@/components/JsonLd";
import Link from "@/components/Link";
import RowLink from "@/components/RowLink";
import { notFound } from "next/navigation";
import { liveWithChange } from "@/lib/champions";
import { Sampled } from "@/components/WinRate";
import { itemBuilderRanges, itemBySlug, itemPages, type ItemPage } from "@/lib/item-pages";
import { RangePicker, RangeView } from "@/components/StatRange";
import { itemSim } from "@/lib/item-sim";
import { itemPurpose, type Result } from "@/lib/item-purpose";
import { itemEstimate } from "@/lib/estimates";
import { itemLift, itemLiftSummary } from "@/lib/analysis";
import { itemTag } from "@/lib/item-tags";
import { pageMeta } from "@/lib/meta";
import { Name, NameWords, T } from "@/components/I18n";
import InfoFold from "@/components/InfoFold";
import { ItemDescription, ItemLabel } from "@/components/ItemLabels";
import descriptions from "@/data/descriptions.json";
import { patchName } from "@/lib/patch-name";
import { signedPts } from "@/components/champion/Ranked";

// One page per item Mayhem players build (lib/item-pages.ts).

export const dynamicParams = false;
export const generateStaticParams = () => itemPages().map((i) => ({ slug: i.slug }));

import WhatItDoes from "@/components/WhatItDoes";
import { whatItDoes } from "@/lib/mechanisms";
const DESC = descriptions as { augments: Record<string, string>; items: Record<string, string> };
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const signed = (v: number, unit = "") => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(unit ? 1 : 0)}${unit}`;
const thousands = (v: number) => `${v >= 0 ? "+" : "−"}${Math.round(Math.abs(v)).toLocaleString("en-US")}`;
// What each simulated result reads as on the "What it's built for" card.
const RESULT: Record<Result, { label: string; fmt: (v: number) => string }> = {
  damage: { label: "{v} damage", fmt: thousands },
  alive: { label: "{v} alive", fmt: (v) => signed(v, " s") },
  taken: { label: "{v} damage taken", fmt: thousands },
  mitigated: { label: "{v} damage blocked", fmt: thousands },
  healing: { label: "{v} healing", fmt: thousands },
  shielding: { label: "{v} shielding", fmt: thousands },
  heal_shield_out: { label: "{v} heals and shields", fmt: thousands },
  cc: { label: "{v} crowd control", fmt: (v) => signed(v, " s") },
};

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const i = itemBySlug((await params).slug);
  if (!i) return {};
  const who = i.builders.length
    ? ` Built most by ${i.builders
        .slice(0, 3)
        .map((b) => b.name)
        .join(", ")}.`
    : "";
  // Search results show about 160 characters: the first few stats, and the item's own text when it has few.
  const stats = i.stats.slice(0, 5).join(", ") || "item";
  const desc = `${i.name}: ${stats}${i.cost ? `, ${i.cost} gold` : ""}.${who}`;
  let full = desc;
  if (desc.length < 80)
    for (const s of (DESC.items[String(i.id)] ?? "").replace(/§/g, "").split(/(?<=\.)\s+/)) {
      if (!s || full.length + s.length > 160) break;
      full += ` ${s}`;
    }
  return pageMeta(`/items/${i.slug}`, `${i.name} in ARAM Mayhem`, full, `items:${i.id}`);
}

// Live-patch builders carry the champion's estimated games (lib/sample.ts), for a low-sample tag on rarely built pairs.
function builderList(list: ItemPage["builders"], games?: Map<string, number>) {
  return (
    <div className="rank builders">
      {list.map((b) => (
        <RowLink key={b.id} href={`/champions/${b.id}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="icon" src={`/icons/champions/${b.id}.webp`} alt="" width={24} height={24} loading="lazy" />
          <span className="rank-name">
            <NameWords kind="champions" id={b.id}>
              {b.name}
            </NameWords>
          </span>
          <span className="rank-v">
            <T ns="items" v={{ pct: pct(b.pickRate) }}>
              {"{pct} build"}
            </T>
          </span>
          <span className={`rank-v ${b.winRate !== null && b.winRate >= 0.52 ? "wr-good" : ""}`}>
            {b.winRate !== null ? (
              <Sampled n={games?.has(b.id) ? games.get(b.id)! * b.pickRate : undefined} p={b.winRate}>
                <T ns="items" v={{ pct: pct(b.winRate) }}>
                  {"{pct} win"}
                </T>
              </Sampled>
            ) : (
              ""
            )}
          </span>
        </RowLink>
      ))}
    </div>
  );
}

export default async function ItemPage({ params }: { params: Promise<{ slug: string }> }) {
  const i = itemBySlug((await params).slug);
  if (!i) notFound();
  const sim = itemSim(i.id);
  const purpose = itemPurpose(i.id);
  const est = itemEstimate(i.id);
  const lift = itemLift(i.id);
  const adjusted = lift && est ? { ...lift, rankTotal: itemLiftSummary()?.ranked ?? 0 } : null;
  // Who builds it over other ranges, from saved patches; the live patch keeps the page's own list.
  const { ranges: allRanges, builders: rangeBuilders } = itemBuilderRanges();
  const byRange = rangeBuilders.get(i.id) ?? {};
  const ranges = allRanges.filter((r) => r.key === "live" || byRange[r.key]?.length);
  return (
    <>
      <Breadcrumbs
        trail={[
          ["Items", "/tier-list?tab=items"],
          [i.name, `/items/${i.slug}`],
        ]}
      />
      <section className="champ-hero aug-hero">
        <p className="eyebrow">
          <Link href="/tier-list?tab=items">
            <T ns="items">Items</T>
          </Link>
        </p>
        <div className="aug-hero-title">
          {i.icon && (
            <span className="tilt-icon" data-tilt data-rarity="gold">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="aug-hero-icon item-hero-icon" src={i.icon} alt="" width={72} height={72} />
            </span>
          )}
          <div>
            <h1>
              <Name kind="items" id={i.id}>
                {i.name}
              </Name>{" "}
              <span className="champ-hero-sub">
                <T ns="items">in ARAM Mayhem</T>
              </span>
            </h1>
            {/* The Mayhem shop's own label for what it's for ("Anti-Healing"), components/ItemLabels.tsx. */}
            <ItemLabel id={i.id} />
          </div>
        </div>
        {DESC.items[String(i.id)] && <ItemDescription id={i.id}>{DESC.items[String(i.id)]}</ItemDescription>}
        {i.tags.length > 0 && (
          <p className="item-tags-row">
            {i.tags.map((t) => (
              <RowLink key={t} href={`/tier-list?tab=items&itag=${t}`} className="item-tag" data-group={itemTag(t)?.group}>
                <T ns="items">{itemTag(t)?.label ?? t}</T>
              </RowLink>
            ))}
          </p>
        )}
        <div className="stat-row">
          {i.cost > 0 && (
            <div>
              <b>{i.cost.toLocaleString("en-US")}</b>
              <span>
                <T ns="items">gold</T>
              </span>
            </div>
          )}
          {i.stats.map((s) => {
            const [, value, label] = s.match(/^([\d.+%-]+)\s+(.+)$/) ?? [null, s, ""];
            return (
              <div key={s}>
                <b>{value}</b>
                <span>{label && <T ns="items">{label}</T>}</span>
              </div>
            );
          })}
        </div>
        {i.stats.some((x) => /Critical Strike Chance/i.test(x)) && (
          <p className="cp-mini">
            <T ns="items">In Mayhem, crit chance over 100% turns into 0.75 adaptive force per 1%.</T>
          </p>
        )}
        {/* Finished items only: holding a component at game end mostly says the build wasn't finished. */}
        {(i.tier === "legendary" || i.tier === "boots") && (
          <WhatItDoes effects={whatItDoes("items", i.id, { shield: /shield/i.test(DESC.items[String(i.id)] ?? "") })} />
        )}
      </section>
      {(i.from.length > 0 || i.into.length > 0) && (
        <section className="card" data-accent="gold">
          <div className="card-head">
            <h2>
              <T ns="items">Recipe</T>
            </h2>
          </div>
          {(
            [
              ["Built from", i.from],
              ["Builds into", i.into],
            ] as const
          ).map(
            ([label, parts]) =>
              parts.length > 0 && (
                <div key={label}>
                  <p className="item-recipe-label">
                    <T ns="items">{label}</T>
                  </p>
                  <div className="item-recipe">
                    {parts.map((r) => {
                      const body = (
                        <>
                          {r.icon && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img className="icon" src={r.icon} alt="" width={28} height={28} loading="lazy" />
                          )}
                          <span>
                            {r.count > 1 && `${r.count}× `}
                            <Name kind="items" id={r.id}>
                              {r.name}
                            </Name>
                          </span>
                          {r.cost > 0 && <small>{r.cost.toLocaleString("en-US")}</small>}
                        </>
                      );
                      return r.slug ? (
                        <Link key={r.id} href={`/items/${r.slug}`}>
                          {body}
                        </Link>
                      ) : (
                        <span key={r.id}>{body}</span>
                      );
                    })}
                  </div>
                </div>
              ),
          )}
        </section>
      )}
      {est && (
        <section className="card item-card" data-accent="gold">
          <div className="card-head">
            <h2>
              <T ns="items">How it does</T>
            </h2>
            <EstMark />
          </div>
          <div className="stat-row">
            <div>
              <b className={est.winRate >= 0.52 ? "wr-high" : est.winRate <= 0.48 ? "wr-low" : ""}>{pct(est.winRate)}</b>
              <span>
                <T ns="items">win rate</T>
              </span>
            </div>
            <div>
              <b className={est.lift >= 0.005 ? "delta-up" : est.lift <= -0.005 ? "delta-down" : ""}><T ns="tables" v={{ n: signedPts(est.lift) }}>{"{n} pts"}</T></b>
              <span>
                <T ns="items">win rate boost</T>
              </span>
            </div>
            {adjusted && (
              <div>
                <b className={adjusted.adjusted >= 0.005 ? "delta-up" : adjusted.adjusted <= -0.005 ? "delta-down" : ""}>
                  <T ns="tables" v={{ n: signedPts(adjusted.adjusted) }}>{"{n} pts"}</T>
                </b>
                <span>
                  <T ns="items">boost among finished builds</T>
                </span>
              </div>
            )}
            <div>
              <b>{pct(est.buildShare)}</b>
              <span>
                <T ns="items">of builds</T>
              </span>
            </div>
            {est.slots.some((s) => s > 0) && (
              <div>
                <b>{est.slots.map((s) => pct(s)).join(" · ")}</b>
                <span>
                  {/* the item's place in popular 3-item builds, not the order players buy it in (data/estimates/build.py) */}
                  <T ns="items">1st · 2nd · 3rd in popular builds</T>
                </span>
              </div>
            )}
          </div>
          {adjusted && adjusted.rank_adjusted !== undefined && (
            <InfoFold>
              <p className="table-note">
                <T ns="items" v={{ n: adjusted.rank_adjusted, total: adjusted.rankTotal }}>
                  {"The boost among finished builds compares the item with its champions' other completed builds, so a champion whose finished games simply go better or worse does not count for or against it. Ranked {n} of {total} legendary items by this boost."}
                </T>
              </p>
            </InfoFold>
          )}
          {est.granted && (
            <p className="table-note">
              <T ns="items">Some augments also grant this item.</T>
            </p>
          )}
        </section>
      )}
      {i.builders.length > 0 && (
        <section className="card item-card" data-accent="tier">
          <div className="card-head">
            <h2>
              <T ns="items">Built most by</T>
            </h2>
          </div>
          <RangePicker ranges={ranges} />
          <RangeView
            views={{
              live: builderList(i.builders, new Map(liveWithChange().live.flatMap((c) => (c.sample ? [[c.name, c.sample]] : [])))),
              ...Object.fromEntries(ranges.flatMap((r) => (r.key !== "live" && byRange[r.key]?.length ? [[r.key, builderList(byRange[r.key]!)]] : []))),
            }}
          />
        </section>
      )}
      {i.builders.length === 0 && i.tier !== "reward" && (
        <p className="table-note">
          <T ns="items">Rarely bought in ARAM Mayhem, so it has no win rate yet.</T>
        </p>
      )}
      {sim && (
        <section className="card item-sim" data-accent="sim">
          <div className="card-head">
            <h2>
              <T ns="items">Simulated damage</T>
            </h2>
            <Link href="/simulator">
              <T ns="items">Open the simulator →</T>
            </Link>
          </div>
          <div className="stat-row">
            <div>
              <b className={sim.gain >= 0.03 ? "wr-high" : sim.gain < 0 ? "wr-low" : ""}>{signed(sim.gain * 100, "%")}</b>
              <span>
                <T ns="items">damage</T>
              </span>
            </div>
            <div>
              <b>{signed(sim.alive, " s")}</b>
              <span>
                <T ns="items">time alive</T>
              </span>
            </div>
          </div>
          <div className="rank builders">
            {sim.champs.map((c) => (
              <RowLink key={c.id} href={`/champions/${c.id}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="icon" src={`/icons/champions/${c.id}.webp`} alt="" width={24} height={24} loading="lazy" />
                <span className="rank-name">
                  <NameWords kind="champions" id={c.id}>
                    {c.name}
                  </NameWords>
                </span>
                <span className={`rank-v ${c.gain >= 0.03 ? "wr-good" : ""}`}>
                  <T ns="items" v={{ v: signed(c.gain * 100, "%") }}>
                    {"{v} damage"}
                  </T>
                </span>
                <span className="rank-v">{c.dps.toLocaleString("en-US")} DPS</span>
              </RowLink>
            ))}
          </div>
          <InfoFold>
            <p className="table-note">
              <T ns="items" v={{ patch: patchName(sim.patch) }}>
                {
                  "Simulated on patch {patch}: each champion's best simulated build with and without this item, in the same fights. The top line is the middle result across these champions."
                }
              </T>
            </p>
          </InfoFold>
        </section>
      )}
      {purpose && (
        <section className="card item-sim item-purpose" data-accent="sim">
          <div className="card-head">
            <h2>
              <T ns="items">{"What it's built for"}</T>
            </h2>
          </div>
          <div className="rank builders">
            {purpose.champs.map((c) => (
              <RowLink key={c.id} href={`/champions/${c.id}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  className="icon"
                  src={`/icons/champions/${c.id}.webp`}
                  alt=""
                  width={24}
                  height={24}
                  loading="lazy"
                />
                <span className="rank-name">
                  <NameWords kind="champions" id={c.id}>
                    {c.name}
                  </NameWords>
                </span>
                <span
                  className={`rank-v ${!c.bestCase && c.rank <= Math.ceil(c.of / 3) ? "wr-good" : ""}`}
                >
                  <T ns="items" v={{ rank: c.rank, of: c.of }}>
                    {"#{rank} of {of}"}
                  </T>
                </span>
                {c.shown.length > 0 && (
                  <span className="purpose-r">
                    {c.shown.map((r, n) => (
                      <span key={r.key}>
                        {n > 0 && " · "}
                        <T ns="items" v={{ v: RESULT[r.key].fmt(r.value) }}>
                          {RESULT[r.key].label}
                        </T>
                      </span>
                    ))}
                  </span>
                )}
              </RowLink>
            ))}
          </div>
          <InfoFold>
            <p className="table-note">
              <T ns="items" v={{ patch: patchName(purpose.patch) }}>
                {
                  "Where this item ranks among each champion's ten most held items, judged on what that champion's role builds items for: the simulator runs its real build with and without each item, and each role's mix of damage, damage taken, crowd control, healing and shields is fitted on real item win rates (patch {patch}). A role whose mix doesn't beat damage alone on two patches is judged on damage."
                }
              </T>
            </p>
            {purpose.champs.some((c) => c.bestCase) && (
              <p className="table-note">
                <T ns="items">
                  {
                    "Best case: the simulator uses this item's active perfectly in every fight, so its rank here is an upper bound."
                  }
                </T>
              </p>
            )}
          </InfoFold>
        </section>
      )}
      <p className="patch-note">
        <T ns="items">{"Build rate is the share of that champion's games where they finished the item."}</T>
      </p>
    </>
  );
}
