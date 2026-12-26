import type { Metadata } from "next";
import EstMark from "@/components/EstMark";
import { Breadcrumbs } from "@/components/JsonLd";
import Link from "@/components/Link";
import RowLink from "@/components/RowLink";
import { notFound } from "next/navigation";
import { augmentBySlug, augmentPages } from "@/lib/augments";
import { livePatch } from "@/lib/highlights";
import { pageMeta } from "@/lib/meta";
import { readRepoJson } from "@/lib/repo-data";
import { augmentStages, rarityOdds } from "@/lib/estimates";
import Synergies from "@/components/Synergies";
import { augmentSynergies, fewGames, publicSynergies } from "@/lib/synergies";
import ShareButton from "@/components/ShareButton";
import ShareCard from "@/components/ShareCard";
import { Description, Name, T } from "@/components/I18n";
import descriptions from "@/data/descriptions.json";
import { patchName } from "@/lib/patch-name";
import { augmentRanges } from "@/lib/stat-ranges";
import { RangePicker, RangeView } from "@/components/StatRange";
import AugmentDeepScore from "@/components/AugmentDeepScore";
import { whatItDoes } from "@/lib/mechanisms";
import { augmentTiers } from "@/lib/augment-tiers";
import { AUGMENT_DEEPSCORE_HELP } from "@/lib/deepscore";
import { SHOW_AUGMENT_SCORES, SHOW_AUGMENT_WIN_RATES } from "@/lib/augment-policy";
import { OwnerAugmentWinRate, OwnerRoundLift } from "@/components/OwnerWinRate";
import { augmentTiming } from "@/lib/augment-timing";
import { augmentGotchas } from "@/lib/augment-gotchas";
import { KING_ME, TRANSMUTE, WEAPON_OF_DESTINY } from "@/lib/engine/build-engine";
import { augmentItemList } from "@/lib/augment-item-tiers";
import { ProjectedMark, RIGHT_ITEMS_WHY } from "@/components/AugmentItems";
import DeepScore from "@/components/DeepScore";
import { itemPages } from "@/lib/item-pages";
import { augmentPool, latestPoolPatch } from "@/lib/pool-change";
import { champName } from "@/lib/highlights";
import ShowMore from "@/components/champion/ShowMore";

// The right-items value's items (lib/augment-tiers.ts rightItems), those with a page and an icon.
function rightItemIcons(ids: number[]) {
  const pages = new Map(itemPages().map((p) => [p.id >= 100000 ? p.id % 10000 : p.id, p]));
  return ids.flatMap((id) => {
    const p = pages.get(id);
    return p?.slug && p.icon ? [{ id: p.id, slug: p.slug, name: p.name, icon: p.icon }] : [];
  });
}

// Champion icons shown before "Show all" in the Not offered to / Only offered to card (one row on a phone).
const POOL_SHOWN = 8;

// One page per augment, so each can be found in search (lib/augments.ts).
export const dynamicParams = false;
export const generateStaticParams = () => augmentPages().map((a) => ({ slug: a.slug }));

const DESC = descriptions as { augments: Record<string, string>; items: Record<string, string> };
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const RARITY: Record<string, string> = {
  silver: "Silver",
  gold: "Gold",
  prismatic: "Prismatic",
};
type Odds = Record<string, { pool: number; offer: number; withRerolls: number }>;
const odds = (tier: string) => readRepoJson<{ odds?: Odds }>("guide/augment_rules.json")?.odds?.[RARITY[tier] ?? tier];

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const a = augmentBySlug((await params).slug);
  if (!a) return {};
  // Most picked by, not "best on": that list ranks champions by the augment's win rate boost (owner view only).
  const best = a.pickers.length
    ? ` Picked most by ${a.pickers
        .slice(0, 3)
        .map((c) => c.name)
        .join(", ")}.`
    : "";
  return pageMeta(
    `/augments/${a.slug}`,
    `${a.name} ARAM Mayhem Augment`,
    SHOW_AUGMENT_WIN_RATES
      ? `${a.name} is a ${RARITY[a.tier] ?? a.tier} ARAM Mayhem augment with a ${pct(a.winRate)} win rate on patch ${patchName(livePatch())}.${best}`
      : `${a.name} is a ${RARITY[a.tier] ?? a.tier} ARAM Mayhem augment, picked ${pct(a.pickRate)} of the time it's offered on patch ${patchName(livePatch())}.${best}`,
    `augments:${a.id}`,
  );
}

export default async function AugmentPage({ params }: { params: Promise<{ slug: string }> }) {
  const a = augmentBySlug((await params).slug);
  if (!a) notFound();
  const patch = livePatch() && patchName(livePatch());
  const offer = odds(a.tier);
  const stages = augmentStages(a.id);
  // Pays off taken early or late (lib/augment-timing.ts): the word only, the lifts by round are the owner's.
  const timing = augmentTiming(a.id);
  // "Good to know" (lib/augment-gotchas.ts): when it can show up, what it needs, what stops it, players' claims.
  const gotchas = augmentGotchas(a.id);
  // Items it makes better (simulated, lib/augment-item-tiers.ts) replace the Synergies "Items" tab, which only listed
  // what its champions usually build with or without it.
  const betterItems = augmentItemList(a.id);
  const synergies = publicSynergies(augmentSynergies(a.id)).filter((t) => !(betterItems && t.id === "items"));
  const rarity = rarityOdds(a.tier);
  const score = augmentTiers().find((x) => x.id === a.id);
  // The live patch keeps the page's own numbers; other ranges come from saved patches.
  const { ranges: allRanges, stats: rangeStats } = augmentRanges();
  const mine = rangeStats.get(a.id) ?? {};
  const ranges = allRanges.filter((r) => r.key === "live" || mine[r.key]);
  // Riot offers each augment to only some champions: list the shorter side (lib/pool-change.ts augmentPool).
  const poolPatch = latestPoolPatch();
  const pool = poolPatch ? augmentPool(String(a.id), poolPatch) : null;
  const poolOnly = pool && pool.notOffered.length > 0 && pool.offered.length < pool.notOffered.length;
  const poolList = pool ? (poolOnly ? pool.offered : pool.notOffered) : [];
  const poolIcon = (c: string) => (
    <Link key={c} href={`/champions/${c}`} className={`pool-champ ${poolOnly ? "pool-back" : "pool-cut"}`} title={champName(c)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/icons/champions/${c}.webp`} alt={champName(c)} width={28} height={28} loading="lazy" />
    </Link>
  );
  return (
    <>
      <Breadcrumbs
        trail={[
          ["Augments", "/tier-list?tab=augments"],
          [a.name, `/augments/${a.slug}`],
        ]}
      />
      <section className="champ-hero aug-hero">
        <p className="eyebrow">
          <Link href="/tier-list?tab=augments">
            <T ns="augments">Augments</T>
          </Link>
        </p>
        <div className="aug-hero-title">
          <span className="tilt-icon" data-tilt data-rarity={a.tier}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="aug-hero-icon" data-tier={a.tier} src={`/icons/augments/${a.id}.webp`} alt="" width={72} height={72} />
          </span>
          <h1>
            <Name kind="augments" id={a.id}>
              {a.name}
            </Name>{" "}
            <span className="champ-hero-sub">
              <T ns="augments">ARAM Mayhem augment</T>
            </span>
          </h1>
        </div>
        {DESC.augments[String(a.id)] && (
          <Description kind="augments" id={a.id}>
            {DESC.augments[String(a.id)]}
          </Description>
        )}
        {/* Random-draw cards (engine rule transmuteDraw): the apps adjust their score live. */}
        {SHOW_AUGMENT_SCORES && TRANSMUTE[a.id] && (
          <p className="cp-mini">
            {TRANSMUTE[a.id].swap ? (
              <T ns="augments">Random draw: the score here averages every result. In game, the app adjusts it for what is left to draw (augments already shown never return) and for the augments you hold, which it would replace. Estimated.</T>
            ) : (
              <T ns="augments">Random draw: the score here averages every result. In game, the app adjusts it for what is left to draw (augments already shown never return). Estimated.</T>
            )}
          </p>
        )}
        {/* slotFirst (engine): these upgrade the first Legendary in slots 1-6. */}
        {(a.id === WEAPON_OF_DESTINY || a.id === KING_ME) && (
          <p className="cp-mini">
            <T ns="augments">It upgrades the first Legendary in your inventory (slots 1 to 6): move the item you want upgraded to slot 1 first. In game, the app says which.</T>
          </p>
        )}
        <div className="stat-row">
          <div>
            <b className="has-chip">
              <span className={`chip tier-${a.tier}`}>
                <T ns="augments">{RARITY[a.tier] ?? a.tier}</T>
              </span>
            </b>
            <span>
              <T ns="augments">rarity</T>
            </span>
          </div>
          <RangeView
            views={{
              live: (
                <>
                  {SHOW_AUGMENT_WIN_RATES ? (
                    <div>
                      <b className={a.winRate >= 0.52 ? "wr-high" : a.winRate <= 0.48 ? "wr-low" : ""}>{pct(a.winRate)}</b>
                      <span>
                        {a.winRank ? (
                          <T ns="augments" v={{ rank: a.winRank, of: a.of }}>
                            {"win rate, #{rank} of {of}"}
                          </T>
                        ) : (
                          <T ns="augments">win rate</T>
                        )}
                      </span>
                    </div>
                  ) : (
                    <>
                      {/* Pick rate view (lib/augment-policy.ts): the DeepScore is the signed-in owner's only. */}
                      <AugmentDeepScore
                        id={a.id}
                        value={SHOW_AUGMENT_SCORES ? score?.deepScore : undefined}
                        help={AUGMENT_DEEPSCORE_HELP}
                        effects={whatItDoes("augments", a.id, { shield: /shield/i.test(DESC.augments[String(a.id)] ?? "") })}
                      />
                      {SHOW_AUGMENT_SCORES && score?.rightItems && (
                        // Projected (lib/augment-tiers.ts rightItems): its score with the items it works with, for
                        // augments whose holders mostly miss them (Nico 2026-12-06).
                        <div className="aug-right-items">
                          <b>
                            <DeepScore value={score.rightItems.deepScore} help={AUGMENT_DEEPSCORE_HELP} />
                            <ProjectedMark why={RIGHT_ITEMS_WHY} />
                          </b>
                          <span>
                            <T ns="augment-items">with the right items</T>{" "}
                            {rightItemIcons(score.rightItems.items).map((i) => (
                              <Link key={i.id} href={`/items/${i.slug}`} title={i.name} className="aug-right-item">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={i.icon} alt={i.name} width={18} height={18} loading="lazy" />
                              </Link>
                            ))}
                          </span>
                        </div>
                      )}
                      <OwnerAugmentWinRate id={a.id} of={a.of} />
                    </>
                  )}
                  <div>
                    <b>{pct(a.pickRate)}</b>
                    <span>
                      {a.pickRank ? (
                        <T ns="augments" v={{ rank: a.pickRank, of: a.of }}>
                          {"pick rate, #{rank} of {of}"}
                        </T>
                      ) : (
                        <T ns="augments">pick rate</T>
                      )}
                    </span>
                  </div>
                </>
              ),
              ...Object.fromEntries(
                ranges.flatMap((r) => {
                  const x = mine[r.key];
                  if (r.key === "live" || !x) return [];
                  return [
                    [
                      r.key,
                      <>
                        {SHOW_AUGMENT_WIN_RATES && (
                          <div>
                            <b className={x.winRate >= 0.52 ? "wr-high" : x.winRate <= 0.48 ? "wr-low" : ""}>{pct(x.winRate)}</b>
                            <span>
                              <T ns="augments" v={{ rank: x.winRank, of: x.of }}>
                                {"win rate, #{rank} of {of}"}
                              </T>
                            </span>
                          </div>
                        )}
                        <div>
                          <b>{pct(x.pickRate)}</b>
                          <span>
                            <T ns="augments" v={{ rank: x.pickRank, of: x.of }}>
                              {"pick rate, #{rank} of {of}"}
                            </T>
                          </span>
                        </div>
                      </>,
                    ],
                  ];
                }),
              ),
            }}
          />
        </div>
        <RangePicker ranges={ranges} />
        {offer && (
          <p className="aug-odds">
            <T
              ns="augments"
              v={{
                offer: pct(offer.offer),
                rerolls: pct(offer.withRerolls),
                pool: offer.pool,
              }}
            >
              {`Offered in {offer} of ${RARITY[a.tier]} selections ({rerolls} using every reroll), one of {pool} ${RARITY[a.tier]} augments.`}
            </T>{" "}
            <Link className="inline-link" href="/info#stages">
              <T ns="augments">How augment picks work</T>
            </Link>
          </p>
        )}
        <p className="champ-hero-links">
          <ShareButton title={a.name} />
          <ShareCard
            spec={{
              title: a.name,
              subtitle: `${RARITY[a.tier] ?? a.tier} augment · Patch ${patch ?? ""}`,
              icon: `/icons/augments/${a.id}.webp`,
              stats: SHOW_AUGMENT_WIN_RATES
                ? [
                    {
                      label: "Win rate",
                      value: pct(a.winRate),
                      tone: a.winRate >= 0.52 ? "good" : a.winRate <= 0.48 ? "bad" : undefined,
                    },
                    { label: "Pick rate", value: pct(a.pickRate) },
                    ...(a.winRank ? [{ label: "Win rank", value: `#${a.winRank} of ${a.of}` }] : []),
                  ]
                : [
                    ...(SHOW_AUGMENT_SCORES && score ? [{ label: "DeepScore", value: `${Math.round(score.deepScore)} · ${score.tier}` }] : []),
                    { label: "Pick rate", value: pct(a.pickRate) },
                    ...(a.pickRank ? [{ label: "Pick rank", value: `#${a.pickRank} of ${a.of}` }] : []),
                  ],
              row: a.pickers.length
                ? {
                    label: "Picked most by",
                    icons: a.pickers.slice(0, 6).map((b) => `/icons/champions/${b.id}.webp`),
                  }
                : undefined,
              url: `https://deeparam.com/augments/${a.slug}`,
            }}
          />
        </p>
      </section>
      <div className="bento">
        {synergies.length > 0 && (
          <section className="card span-all" data-accent="duo" id="synergies">
            <div className="card-head">
              <h2>
                <T ns="augments">Synergies</T>
              </h2>
              <EstMark />
            </div>
            <Synergies tabs={synergies} few={fewGames()} subject={{ kind: "augments", id: a.id, name: a.name }} />
          </section>
        )}
        {betterItems && (
          <section className={`card ${a.pickers.length > 0 && synergies.length === 0 ? "span-6" : "span-all"}`} data-accent="sim" id="items">
            <div className="card-head">
              <h2>
                <T ns="augment-items">Items it makes better</T>
              </h2>
              <span className="card-note">
                <T ns="augment-items">Simulated</T>
              </span>
            </div>
            <div className="rank plain">
              {[...betterItems.items]
                .sort((x, y) => y.rank - x.rank)
                .slice(0, 6)
                .map((i) => {
                  const body = (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img className="icon" src={i.icon} alt="" width={24} height={24} loading="lazy" />
                      <span className="rank-name">
                        <Name kind="items" id={i.id}>
                          {i.name}
                        </Name>
                      </span>
                      {i.projected && <ProjectedMark />}
                      <span className={`chip tier-${i.tier.toLowerCase()}`}>{i.tier}</span>
                    </>
                  );
                  return i.slug ? (
                    <RowLink key={i.id} href={`/items/${i.slug}`}>
                      {body}
                    </RowLink>
                  ) : (
                    <div key={i.id}>{body}</div>
                  );
                })}
            </div>
            <p className="table-note">
              <T ns="augment-items">What this augment adds to each item, simulated for the champions who take it.</T>{" "}
              <Link className="inline-link" href={`/tier-list?tab=augment-items&aug=${betterItems.slug}`}>
                <T ns="augment-items">Every item ranked →</T>
              </Link>
            </p>
          </section>
        )}
        {/* The Synergies table's Champions list already has these champions and numbers (2026-12-05 site sweep), so
            "Picked most by" shows only when there are no synergies. */}
        {a.pickers.length > 0 && synergies.length === 0 && (
          <section className="card span-6" data-accent="gold">
            <div className="card-head">
              <h2>
                <T ns="augments">Picked most by</T>
              </h2>
            </div>
            <div className="rank plain">
              {a.pickers.map((c) => (
                <RowLink key={c.id} href={`/champions/${c.id}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className="icon" src={`/icons/champions/${c.id}.webp`} alt="" width={24} height={24} loading="lazy" />
                  <span className="rank-name">
                    <Name kind="champions" id={c.id}>
                      {c.name}
                    </Name>
                  </span>
                  <span className="rank-v">{pct(c.pickRate)}</span>
                </RowLink>
              ))}
            </div>
          </section>
        )}
        {pool && poolList.length > 0 && (
          <section className="card span-6" data-accent="lab" id="pool">
            <div className="card-head">
              <h2>{poolOnly ? <T ns="augments">Only offered to</T> : <T ns="augments">Not offered to</T>}</h2>
              <span className="card-note">
                <T ns="augments" v={{ n: pool.offered.length, total: pool.offered.length + pool.notOffered.length }}>
                  {"offered to {n} of {total} champions"}
                </T>
              </span>
            </div>
            {/* The first icons only, the rest behind "Show all" (ShowMore.tsx): a full list here is up to ~70
                icons, the biggest part of the page's weight on a phone. */}
            <ShowMore className="pool-champs pool-page" total={poolList.length} limit={POOL_SHOWN} rest={poolList.slice(POOL_SHOWN).map(poolIcon)}>
              {poolList.slice(0, POOL_SHOWN).map(poolIcon)}
            </ShowMore>
          </section>
        )}
        {stages && (
          <section className="card span-6" data-accent="sim">
            <div className="card-head">
              <h2>
                <T ns="augments">When it&apos;s picked</T>
              </h2>
              {!stages.real && <EstMark />}
            </div>
            {timing && (
              <p className={`aug-timing ${timing === "early" ? "up" : "down"}`}>
                {timing === "early" ? (
                  <T ns="augments">Best taken early: players who take it at an earlier augment pick win clearly more often with it.</T>
                ) : (
                  <T ns="augments">Better later: players who take it at a later augment pick win clearly more often with it.</T>
                )}
              </p>
            )}
            <div className="rank plain aug-stages">
              {stages.stages.map((share, k) => (
                <div key={k} className={k + 1 === stages.usual ? "is-top" : undefined}>
                  <span className="rank-name">
                    <T ns="augments" v={{ n: k + 1 }}>
                      {"Augment {n}"}
                    </T>
                  </span>
                  <span className="rank-v">
                    {pct(share)} <OwnerRoundLift id={a.id} round={k + 1} />
                  </span>
                  {rarity && (
                    <span className="rank-v">
                      <T ns="augments" v={{ pct: pct(rarity.byStage[k]) }}>
                        {"{pct} of picks here are this rarity"}
                      </T>
                    </span>
                  )}
                </div>
              ))}
            </div>
            <p className="table-note">
              <T ns="augments">Share of this augment&apos;s picks at each augment selection, and how often a pick there is of its rarity.</T>
            </p>
          </section>
        )}
        {gotchas.length > 0 && (
          <section className="card span-6" data-accent="lab" id="good-to-know">
            <div className="card-head">
              <h2>
                <T ns="augments">Good to know</T>
              </h2>
            </div>
            <dl className="aug-gotchas">
              {gotchas.map((g, i) =>
                g.kind === "rounds" ? (
                  <div key={i}>
                    <dt>
                      <T ns="augments">When can it show up?</T>
                    </dt>
                    <dd>
                      <T ns="augments" v={{ picks: g.rounds.join(", "), pct: pct(g.share) }}>
                        {"Only at augment picks {picks}: {pct} of its picks are there."}
                      </T>
                    </dd>
                  </div>
                ) : g.kind === "requires" ? (
                  <div key={i}>
                    <dt>
                      <T ns="augments">Does it need another augment?</T>
                    </dt>
                    <dd>
                      <T ns="augments" v={{ names: g.names.join(", ") }}>
                        {"Yes: it's only offered once you hold {names}."}
                      </T>
                    </dd>
                  </div>
                ) : g.kind === "blocked" ? (
                  <div key={i}>
                    <dt>
                      <T ns="augments">Can an item keep it away?</T>
                    </dt>
                    <dd>
                      <T ns="augments">Yes: it stops being offered once you&apos;ve built</T>{" "}
                      {g.items.map((it, k) => (
                        <span key={k}>
                          {k > 0 && ", "}
                          {it.href ? (
                            <Link className="inline-link" href={it.href}>
                              {it.name}
                            </Link>
                          ) : (
                            it.name
                          )}
                        </span>
                      ))}
                      .
                    </dd>
                  </div>
                ) : (
                  <div key={i}>
                    <dt>{g.claim}</dt>
                    <dd>
                      <b className={`aug-verdict ${g.verdict}`}>
                        {g.verdict === "real" ? (
                          <T ns="augments">Real</T>
                        ) : g.verdict === "small" ? (
                          <T ns="augments">Real, but small</T>
                        ) : g.verdict === "myth" ? (
                          <T ns="augments">Myth</T>
                        ) : (
                          <T ns="augments">Not clear yet</T>
                        )}
                      </b>{" "}
                      <Link className="inline-link" href="/kitchen?tab=myths">
                        <T ns="augments">How we checked</T>
                      </Link>
                    </dd>
                  </div>
                ),
              )}
            </dl>
          </section>
        )}
      </div>
      <p className="patch-note">
        {synergies.length === 0 && a.pickers.length > 0 && (
          <>
            <T ns="augments">{"\u201cPicked most by\u201d shows the share of each champion's games where they took this augment."}</T>{" "}
          </>
        )}
        <Link className="inline-link" href="/tier-list?tab=augments">
          <T ns="augments">Every augment ranked S to D is on the Tier List →</T>
        </Link>
      </p>
    </>
  );
}
