import type { Metadata } from "next";
import { SHOW_AUGMENT_WIN_RATES } from "@/lib/augment-policy";
import { OwnerRecapWinRate } from "@/components/OwnerWinRate";
import { Breadcrumbs } from "@/components/JsonLd";
import Link from "@/components/Link";
import RowLink from "@/components/RowLink";
import { notFound } from "next/navigation";
import { pageMeta } from "@/lib/meta";
import { recap, recapPatches, type AugRef } from "@/lib/patches";
import { Description, LocalDate, Name, T } from "@/components/I18n";
import { augmentPages } from "@/lib/augments";
import descriptions from "@/data/descriptions.json";
import { patchName, patchVersion } from "@/lib/patch-name";
import { setOf } from "@/lib/sets";
import { patchImpact, settlingOf, shiftsOf, typicalSettling } from "@/lib/analysis";
import PatchImpact from "./PatchImpact";

// One recap per patch: augment changes and the champions that rose and fell most (lib/patches.ts).

export const dynamicParams = false;
export const generateStaticParams = () => recapPatches().map((patch) => ({ patch: patchName(patch) }));

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const pts = (v: number) => (Math.abs(v) * 100).toFixed(1);

export async function generateMetadata({ params }: { params: Promise<{ patch: string }> }): Promise<Metadata> {
  const r = recap(patchVersion((await params).patch));
  if (!r) return {};
  const top = r.up[0] ? ` ${r.up[0].name} rose the most.` : "";
  return pageMeta(
    `/patches/${patchName(r.patch)}`,
    `ARAM Mayhem Patch ${patchName(r.patch)} Recap`,
    `What changed in ARAM Mayhem on patch ${patchName(r.patch)}: ${[r.added.length && `${r.added.length} augments added`, r.removed.length && `${r.removed.length} removed`, `${r.changed.length} augments changed`].filter(Boolean).join(", ")}.${top}`,
  );
}

const EFFECT = (descriptions as { augments: Record<string, string> }).augments;
// Today's rarity (and win rate, if lib/augment-policy.ts allows it) for augments still in the pool (new ones keep no rarity in the patch history).
const live = () => new Map(augmentPages().map((p) => [String(p.id), p]));

function Aug({ a, info }: { a: AugRef; info?: { tier: string; winRate: number } }) {
  const tier = a.tier || info?.tier;
  // Every row reads the same: name, rarity pill, and the official effect when there is one (augments that have since
  // left the pool keep their rarity from the patch history; round 3 sweep, 2026-12-07).
  const effect = info ? (EFFECT[a.id] ?? "") : "";
  const body = (
    <>
      {a.icon ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="icon" src={`/icons/augments/${a.id}.webp`} alt="" width={24} height={24} loading="lazy" />
      ) : (
        <span className="icon" aria-hidden="true" />
      )}
      <span className="recap-what">
          <span className="recap-title">
            <span className="rank-name">
              <Name kind="augments" id={a.id}>
                {a.name}
              </Name>
            </span>
            {tier && (
              <span className={`recap-rarity ${tier.toLowerCase()}`}>
                <T ns="patches">{tier[0].toUpperCase() + tier.slice(1).toLowerCase()}</T>
              </span>
            )}
          </span>
          {effect && (
            <Description kind="augments" id={a.id}>
              {effect}
            </Description>
          )}
        </span>
      {info && SHOW_AUGMENT_WIN_RATES && (
        <span className={`rank-v ${info.winRate >= 0.52 ? "wr-good" : ""}`}>
          {pct(info.winRate)}
        </span>
      )}
      {info && !SHOW_AUGMENT_WIN_RATES && <OwnerRecapWinRate id={a.id} />}
    </>
  );
  return a.href ? (
    <RowLink href={a.href} data-tilt="soft" data-rarity={a.tier}>
      {body}
    </RowLink>
  ) : (
    <div>{body}</div>
  );
}

export default async function PatchPage({ params }: { params: Promise<{ patch: string }> }) {
  const r = recap(patchVersion((await params).patch));
  if (!r) notFound();
  const pages = live();
  const all = recapPatches();
  const i = all.indexOf(r.patch);
  const newer = i > 0 ? all[i - 1] : null;
  const older = all[i + 1] ?? null;
  const quiet = r.hasAugmentHistory && !r.added.length && !r.removed.length && !r.changed.length && !r.pool.length && !r.off.length && !r.on.length;
  return (
    <>
      <Breadcrumbs
        trail={[
          ["Patches", "/patches"],
          [`Patch ${patchName(r.patch)}`, `/patches/${patchName(r.patch)}`],
        ]}
      />
      <section className="champ-hero">
        <p className="eyebrow">
          <Link href="/patches">
            <T ns="patches">Patches</T>
          </Link>
          {" · "}
          <T ns="patches">{setOf(r.patch).name}</T>
          {setOf(r.patch).first === r.patch && (
            <>
              {" · "}
              <T ns="patches">New set</T>
            </>
          )}
          {r.released && (
            <>
              {" · "}
              <LocalDate
                iso={`${r.released}T12:00:00Z`}
                options={{
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                  timeZone: "UTC",
                }}
              />
            </>
          )}
        </p>
        <h1>
          <T ns="patches" v={{ patch: patchName(r.patch) }}>
            {"Patch {patch}"}
          </T>{" "}
          <span className="champ-hero-sub">
            <T ns="patches">ARAM Mayhem recap</T>
          </span>
        </h1>
        <div className="stat-row">
          {r.added.length > 0 && (
            <div>
              <b>{r.added.length}</b>
              <span>
                <T ns="patches">augments added</T>
              </span>
            </div>
          )}
          {r.removed.length > 0 && (
            <div>
              <b>{r.removed.length}</b>
              <span>
                <T ns="patches">removed</T>
              </span>
            </div>
          )}
          <div>
            <b>{r.changed.length}</b>
            <span>
              <T ns="patches">augments changed</T>
            </span>
          </div>
          <div>
            <b>{r.days}</b>
            <span>
              <T ns="patches">days of games</T>
            </span>
          </div>
        </div>
      </section>
      <div className="bento">
        {r.up.length > 0 && (
          <section className="card span-6" data-accent="tier">
            <div className="card-head">
              <h2>
                <T ns="patches">Rose the most</T>
              </h2>
              <span className="card-note">
                <T ns="patches" v={{ patch: patchName(r.prev) }}>
                  {"win rate vs {patch}"}
                </T>
              </span>
            </div>
            <div className="rank plain recap-movers">
              {r.up.map((c) => (
                <RowLink key={c.id} href={`/champions/${c.id}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className="icon" src={`/icons/champions/${c.id}.webp`} alt="" width={24} height={24} loading="lazy" />
                  <span className="rank-name">
                    <Name kind="champions" id={c.id}>
                      {c.name}
                    </Name>
                  </span>
                  <span className="rank-v">{pct(c.winRate)}</span>
                  <span className="rank-v delta-up">{pts(c.change)}</span>
                </RowLink>
              ))}
            </div>
          </section>
        )}
        {r.down.length > 0 && (
          <section className="card span-6" data-accent="pbe">
            <div className="card-head">
              <h2>
                <T ns="patches">Fell the most</T>
              </h2>
              <span className="card-note">
                <T ns="patches" v={{ patch: patchName(r.prev) }}>
                  {"win rate vs {patch}"}
                </T>
              </span>
            </div>
            <div className="rank plain recap-movers">
              {r.down.map((c) => (
                <RowLink key={c.id} href={`/champions/${c.id}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className="icon" src={`/icons/champions/${c.id}.webp`} alt="" width={24} height={24} loading="lazy" />
                  <span className="rank-name">
                    <Name kind="champions" id={c.id}>
                      {c.name}
                    </Name>
                  </span>
                  <span className="rank-v">{pct(c.winRate)}</span>
                  <span className="rank-v delta-down">{pts(c.change)}</span>
                </RowLink>
              ))}
            </div>
          </section>
        )}
        <PatchImpact impact={patchImpact(r.patch)} settling={settlingOf(r.patch)} typical={typicalSettling()} shifts={shiftsOf(r.patch)} />
        {r.changed.length > 0 && (
          <section className="card span-all" data-accent="sim">
            <div className="card-head">
              <h2>
                <T ns="patches">Augments changed</T>
              </h2>
            </div>
            <ul className="recap-changes">
              {r.changed.map((a) => (
                <li key={a.id}>
                  <div className="rank plain recap-list">
                    <Aug a={a} />
                  </div>
                  <ul>
                    {a.changes.map((x) => (
                      <li key={x.name}>
                        {x.old === "none" ? (
                          <>
                            {x.name}: <T ns="patches">now</T> <b>{x.new}</b>
                          </>
                        ) : x.new === "none" ? (
                          <>
                            {x.name}: <T ns="patches">removed</T>
                          </>
                        ) : (
                          <>
                            {x.name}: <s>{x.old}</s> → <b>{x.new}</b>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>
        )}
        {r.pool.length > 0 && (
          <section className="card span-all" data-accent="duo" id="pool">
            <div className="card-head">
              <h2>
                <T ns="patches">Champion pool changes</T>
              </h2>
              <span className="card-note">
                <span className="pool-cut">−</span> <T ns="patches">no longer offered</T> · <span className="pool-back">+</span>{" "}
                <T ns="patches">offered again</T>
              </span>
            </div>
            {r.poolByChampion.length < r.pool.length ? (
              <ul className="recap-pool">
                {r.poolByChampion.map((c) => (
                  <li key={c.id}>
                    <div className="rank plain recap-list">
                      <RowLink href={`/champions/${c.id}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img className="icon" src={`/icons/champions/${c.id}.webp`} alt="" width={24} height={24} loading="lazy" />
                        <span className="rank-name">
                          <Name kind="champions" id={c.id}>
                            {c.name}
                          </Name>
                        </span>
                      </RowLink>
                    </div>
                    <div className="pool-champs">
                      {c.cut.map((a) => (
                        <PoolAug key={`c${a.id}`} a={a} kind="cut" />
                      ))}
                      {c.back.map((a) => (
                        <PoolAug key={`b${a.id}`} a={a} kind="back" />
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="recap-pool">
                {r.pool.map((a) => (
                  <li key={a.id}>
                    <div className="rank plain recap-list">
                      <Aug a={a} />
                    </div>
                    <div className="pool-champs">
                      {a.cut.map((c) => (
                        <PoolChamp key={`c${c.id}`} c={c} kind="cut" />
                      ))}
                      {a.back.map((c) => (
                        <PoolChamp key={`b${c.id}`} c={c} kind="back" />
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {r.added.length > 0 && (
          <section className="card span-6" data-accent="gold">
            <div className="card-head">
              <h2>
                <T ns="patches">Augments added</T>
              </h2>
              {/* Public viewers get no augment win rates, so no header for them (2026-12-05 site sweep). */}
              {SHOW_AUGMENT_WIN_RATES && (
                <span className="card-note">
                  <T ns="patches">win rate so far</T>
                </span>
              )}
            </div>
            <div className="rank plain recap-list recap-added">
              {/* An added augment with no icon left anywhere (it has since left the pool) is hidden rather than shown half empty. */}
              {r.added
                .filter((a) => a.icon)
                .map((a) => (
                  <Aug key={a.id} a={a} info={pages.get(a.id)} />
                ))}
            </div>
          </section>
        )}
        {/* Still in the game files, but switched off for every champion or switched back on (players track these by hand). */}
        {r.off.length > 0 && (
          <section className="card span-6" data-accent="lab" id="switched-off">
            <div className="card-head">
              <h2>
                <T ns="patches">Augments switched off</T>
              </h2>
              <span className="card-note">
                <T ns="patches">offered to no champion this patch</T>
              </span>
            </div>
            <div className="rank plain recap-list">
              {r.off.map((a) => (
                <Aug key={a.id} a={a} />
              ))}
            </div>
          </section>
        )}
        {r.on.length > 0 && (
          <section className="card span-6" data-accent="gold" id="switched-on">
            <div className="card-head">
              <h2>
                <T ns="patches">Augments back</T>
              </h2>
              <span className="card-note">
                <T ns="patches">offered again after a patch off</T>
              </span>
            </div>
            <div className="rank plain recap-list">
              {r.on.map((a) => (
                <Aug key={a.id} a={a} info={pages.get(a.id)} />
              ))}
            </div>
          </section>
        )}
        {r.removed.length > 0 && (
          <section className="card span-6" data-accent="lab">
            <div className="card-head">
              <h2>
                <T ns="patches">Augments removed</T>
              </h2>
            </div>
            <div className="rank plain recap-list">
              {r.removed.map((a) => (
                <Aug key={a.id} a={a} />
              ))}
            </div>
          </section>
        )}
      </div>
      <p className="patch-note">
        {quiet ? (
          <>{<T ns="patches">No augment changes this patch.</T>} </>
        ) : !r.hasAugmentHistory ? (
          <>{<T ns="patches">{"Augment changes aren't tracked for this patch, only win rates."}</T>} </>
        ) : (
          ""
        )}
        {r.prev ? (
          <T ns="patches" v={{ patch: patchName(r.prev) }}>
            {"Win-rate changes compare each champion with patch {patch}."}
          </T>
        ) : (
          <T ns="patches">Win-rate changes compare each champion with the patch before.</T>
        )}{" "}
        {older && (
          <Link className="inline-link" href={`/patches/${patchName(older)}`}>
            ←{" "}
            <T ns="patches" v={{ patch: patchName(older) }}>
              {"Patch {patch}"}
            </T>
          </Link>
        )}
        {older && newer && " · "}
        {newer && (
          <Link className="inline-link" href={`/patches/${patchName(newer)}`}>
            <T ns="patches" v={{ patch: patchName(newer) }}>
              {"Patch {patch}"}
            </T>{" "}
            →
          </Link>
        )}
      </p>
    </>
  );
}

// A champion whose pool lost (cut) or regained (back) the augment: icon with a red or green mark, name on hover.
function PoolChamp({ c, kind }: { c: { id: string; name: string }; kind: "cut" | "back" }) {
  return (
    <Link href={`/champions/${c.id}`} className={`pool-champ pool-${kind}`} title={c.name}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/icons/champions/${c.id}.webp`} alt={c.name} width={28} height={28} loading="lazy" />
    </Link>
  );
}

// An augment the champion's pool lost (cut) or regained (back), for the by-champion grouping.
function PoolAug({ a, kind }: { a: AugRef; kind: "cut" | "back" }) {
  const img = a.icon ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/icons/augments/${a.id}.webp`} alt={a.name} width={28} height={28} loading="lazy" />
  ) : (
    <span className="pool-noicon">{a.name.slice(0, 2)}</span>
  );
  return a.href ? (
    <Link href={a.href} className={`pool-champ pool-${kind}`} title={a.name}>
      {img}
    </Link>
  ) : (
    <span className={`pool-champ pool-${kind}`} title={a.name}>
      {img}
    </span>
  );
}
