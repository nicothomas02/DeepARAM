"use client";

import { useEffect, useRef, useState } from "react";
import { NameWords, T, useT } from "@/components/I18n";
import RowLink from "@/components/RowLink";
import WinRate, { Sampled } from "@/components/WinRate";
import DeepScore from "@/components/DeepScore";
import FewPlayers from "@/components/champion/FewPlayers";
import ItemNotes from "@/components/champion/ItemNotes";
import { Cell, ItemIcon, ItemName, pct, Row, signed, tone } from "@/components/champion/Ranked";
import type { ChampionLists, LazyTile } from "@/lib/champion-lists";
import TipButton from "@/components/TipButton";
import type { ItemTier } from "@/lib/items";
import { NoBuildData, useBuildTab } from "@/components/champion/FollowBuild";

// The champion page's longest lists, fetched from /data/champion-lists/<Alias> only when a visitor opens them
// (lib/champion-lists.ts): the teammates past the first rows ("Show all") and the "All items" fold. Until the
// numbers arrive a short "Loading…" line holds the place; a failed load offers a retry.

const NS = "champions";
const cache = new Map<string, Promise<ChampionLists>>();
const load = (alias: string) => {
  let p = cache.get(alias);
  if (!p) {
    p = fetch(`/data/champion-lists/${alias}`).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));
    p.catch(() => cache.delete(alias));
    cache.set(alias, p);
  }
  return p;
};

function useLists(alias: string, go: boolean) {
  const [data, setData] = useState<ChampionLists | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!go || data) return;
    let live = true;
    load(alias).then(
      (d) => live && setData(d),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [alias, go, data, tries]);
  const retry = () => {
    setFailed(false);
    setTries((n) => n + 1);
  };
  return { data, failed, retry };
}

function Waiting({ failed, retry }: { failed: boolean; retry: () => void }) {
  if (failed)
    return (
      <p className="cp-lazy" role="status">
        <T ns={NS}>{"Couldn't load this list."}</T>{" "}
        <button type="button" className="cp-lazy-retry" onClick={retry}>
          <T ns="tables">Try again</T>
        </button>
      </p>
    );
  return (
    <p className="cp-lazy" role="status" aria-busy="true">
      <T ns="common">Loading…</T>
    </p>
  );
}

/** Teammate rows past the first `start`, mounted when "Show all" opens the list. */
export function LazyMates({ alias, start }: { alias: string; start: number }) {
  const { data, failed, retry } = useLists(alias, true);
  if (!data) return <Waiting failed={failed} retry={retry} />;
  return (
    <>
      {data.mates.map((m, i) => (
        <Row
          key={m.id}
          rank={start + i + 1}
          cells={
            <>
              <Cell value={<Sampled n={m.games}>{signed(m.synergy)}</Sampled>} label="Win rate boost" tone={tone(m.synergy)} />
              <Cell value={pct(m.pickRate)} label="Pick rate" />
            </>
          }
        >
          <RowLink className="cp-link" href={`/champions/${m.id}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- small local icons */}
            <img className="cp-icon" src={`/icons/champions/${m.id}.webp`} alt="" width={36} height={36} loading="lazy" />
            <span className="cp-name">
              <NameWords kind="champions" id={m.id}>
                {m.name}
              </NameWords>
            </span>
            {/* Neither champion has hard crowd control (lib/cc.ts). */}
            {m.noCC && (
              <span className="cp-pill cp-tag">
                <T ns={NS}>No hard CC</T>
              </span>
            )}
          </RowLink>
        </Row>
      ))}
    </>
  );
}

const TIER_LABEL: Record<ItemTier, string> = {
  legendary: "Legendary",
  boots: "Boots",
  epic: "Epic",
  basic: "Basic",
  starter: "Starter",
  consumable: "Consumables",
  reward: "From augments",
};

/** The "All items" tiles, fetched once the panel comes near the screen (an open fold, or Detailed view).
 *  `legendaryFor`: per build tab other than the default (StyleTabs keys), the legendaries of its style; while one is
 *  open the Legendary tier keeps only those, and says so plainly when it has none (Nico 2026-12-24, AP Zeri). */
export function LazyItems({ alias, help, earlierHelp, legendaryFor }: { alias: string; help: string; earlierHelp: string; legendaryFor?: Record<string, number[]> }) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el || near) return;
    // A closed fold hides the panel (display: none), so it never intersects until opened.
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "800px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  const { data, failed, retry } = useLists(alias, near);
  // No augments (default) | Any augments, switched next to the slot filter (ItemsViewToggle).
  const any = useAnyAugments();
  const view = (r: LazyTile) => (any && r.any ? { ...r, ...r.any } : r);
  const order = (rows: LazyTile[]) =>
    any ? rows.map(view).sort((x, y) => (x.deepScore === undefined ? 1 : 0) - (y.deepScore === undefined ? 1 : 0) || (y.deepScore ?? 0) - (x.deepScore ?? 0)) : rows;
  // The augments that lead players to an item show in the Any augments view, where those players count.
  const shown = (r: LazyTile) => r.notes?.filter((n) => any || !("augment" in n && n.driver));
  const tab = useBuildTab();
  const keep = tab !== null && legendaryFor?.[tab] ? new Set(legendaryFor[tab]) : null;
  const tierRows = <R extends { id: number }>(tier: ItemTier, list: R[]) => (keep && tier === "legendary" ? list.filter((r) => keep.has(r.id)) : list);
  return (
    <div ref={box}>
      {!data ? (
        <Waiting failed={failed} retry={retry} />
      ) : (
        data.items.map(({ tier, rows: all, older: allOlder }) => {
          const rows = tierRows(tier, all);
          const older = tierRows(tier, allOlder);
          return (
          <section key={tier} className="cp-itier" aria-label={TIER_LABEL[tier]}>
            <h4 className="cp-itier-h">
              <T ns={NS}>{TIER_LABEL[tier]}</T> <span>{rows.length + older.length}</span>
            </h4>
            {keep && tier === "legendary" && rows.length + older.length === 0 && <NoBuildData />}
            <div className="cp-strip-x" role="list">
              {order(rows).map((r) => (
                <div key={r.id} className="cp-tile" role="listitem">
                  <ItemIcon id={r.id} info={data.info} />
                  <ItemName id={r.id} info={data.info} />
                  {!!shown(r)?.length && <ItemNotes notes={shown(r)!} item={{ id: r.id, name: data.info[r.id]?.name ?? "" }} />}
                  {r.few && <FewPlayers augment={r.few.augment} build={r.few.build} />}
                  {r.deepScore !== undefined && <DeepScore value={r.deepScore} edge={r.deepEdge} help={help} />}
                  <Cell value={signed(r.lift)} label="Win rate boost" tone={tone(r.lift)} />
                  <Cell value={<WinRate p={r.winRate} n={r.games} />} label="Win rate" />
                  <Cell value={pct(r.pickRate)} label="Pick rate" />
                </div>
              ))}
              {/* Built last patch, not enough games yet on this one: no DeepScore, tagged with its patch. */}
              {older.map((r) => (
                <div key={`earlier-${r.id}`} className="cp-tile" role="listitem">
                  <ItemIcon id={r.id} info={data.info} />
                  <ItemName id={r.id} info={data.info} />
                  <small className="cp-stale-tag" title={earlierHelp}>
                    <T ns={NS} v={{ patch: data.earlierPatch }}>
                      {"Patch {patch}"}
                    </T>
                  </small>
                  <Cell value={<WinRate p={r.winRate} n={r.games} />} label="Win rate" />
                  <Cell value={pct(r.pickRate)} label="Pick rate" />
                </div>
              ))}
            </div>
          </section>
          );
        })
      )}
    </div>
  );
}

// The All items view, shared by the switch and the tiles (the tiles unmount while a slot is open, so it lives here).
const ITEMS_VIEW_EVENT = "cp-items-view";
let anyView = false;
function useAnyAugments() {
  const [any, setAny] = useState(anyView);
  useEffect(() => {
    const on = () => setAny(anyView);
    window.addEventListener(ITEMS_VIEW_EVENT, on);
    on();
    return () => window.removeEventListener(ITEMS_VIEW_EVENT, on);
  }, []);
  return any;
}

/** All items' No augments | Any augments switch (Nico 2026-12-11), beside the slot filter: No augments (the default)
 *  leaves out the players an augment led to an item, as the DeepScores do; Any augments counts everyone and marks the
 *  items augments lead to with those augments' icons. */
export function ItemsViewToggle() {
  const any = useAnyAugments();
  const tc = useT(NS);
  const pick = (v: boolean) => {
    anyView = v;
    window.dispatchEvent(new Event(ITEMS_VIEW_EVENT));
  };
  return (
    <span className="cp-seg cp-items-view" role="group" aria-label={tc("Augments in the numbers")}>
      <TipButton named pressed={!any} parts={[{ t: "Leaves out players an augment led to the item, as the DeepScores do." }]} onClick={() => pick(false)}>
        <T ns={NS}>No augments</T>
      </TipButton>
      <TipButton named pressed={any} parts={[{ t: "Every player, augments or not. Icons mark the augments that lead players to an item." }]} onClick={() => pick(true)}>
        <T ns={NS}>Any augments</T>
      </TipButton>
    </span>
  );
}
