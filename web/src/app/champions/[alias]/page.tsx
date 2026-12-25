/* eslint-disable @next/next/no-img-element -- small local icons */
import EstMark from "@/components/EstMark";
import { cardBuyOrder } from "@/lib/engine/first-buys";
import { leadOf, pathOf, swapPath } from "@/lib/style-path";
import { AUGMENT_SKILLS, CHAMPION_SKILLS } from "@/lib/augment-skills";
import { championSplit } from "@/lib/quick-build";
import { rankUpLabels } from "@/lib/rank-ups";
import type { Metadata } from "next";
import { SHOW_AUGMENT_SCORES, SHOW_AUGMENT_WIN_RATES } from "@/lib/augment-policy";
import { Breadcrumbs } from "@/components/JsonLd";
import Link from "@/components/Link";
import RowLink from "@/components/RowLink";
import SplashAccent from "@/components/SplashAccent";
import WinRateChart from "@/components/WinRateChart";
import WinRate, { Sampled } from "@/components/WinRate";
import DeepScore from "@/components/DeepScore";
import { BUILD_DEEPSCORE_HELP, FIT, ITEM_DEEPSCORE_HELP } from "@/lib/deepscore";
import { FewPickRate } from "@/components/champion/FewPlayers";
import CloseCall from "@/components/champion/CloseCall";
import AvoidTag from "@/components/champion/AvoidTag";
import { tierOfScore } from "@/lib/deepscore-scale";

import BuildWhy from "@/components/champion/BuildWhy";
import BracketRates from "@/components/champion/BracketRates";
import { championBrackets } from "@/lib/brackets";
import { buildWhy } from "@/lib/why-best";
import ChampionShowcase from "@/components/ChampionShowcase";
import { notFound } from "next/navigation";
import { championAliases, championSummary, champList, buildTabScores, projectedStyleScores, tierListBuildScores, type RadarAxis } from "@/lib/champions";
import { TfCard, TfPerf, TfStrip, TfTier, TimeframePicker } from "@/components/champion/Timeframe";
import { historyPatches } from "@/lib/champion-history";
import { matchesByPatch } from "@/lib/sample";
import { closeCall, fewPlayersSpell, FLASH, spellOrder } from "@/lib/card-score";
import { rareSpellWhy } from "@/lib/rare-spells";
import { ANVIL_ICON, ARCH_LABEL } from "@/lib/build-labels";
import { buildTrap } from "@/lib/build-traps";
import {
  buildOrder,
  buildTabStyles,
  championPage,
  scoreRows,
  MIN_PAIR_PICK,
  type ItemRow,
  styleTabSim,
} from "@/lib/champion-page";
import { augmentHref } from "@/lib/augments";
import ArchetypeTags from "@/components/ArchetypeTags";
import {
  championRatings,
  championTagData,
  championTags,
} from "@/lib/champion-tags";
import PlaystyleBars from "@/components/champion/PlaystyleBars";
import { pageMeta } from "@/lib/meta";
import { LocalDate, Name, NameWords, T } from "@/components/I18n";
import { detailDate } from "@/lib/highlights";
import {
  Cell,
  Head,
  ItemIcon,
  Keys,
  Panel,
  pct,
  PickMark,
  RatedCells,
  Row,
  signed,
  SkillCells,
  tone,
} from "@/components/champion/Ranked";
import SlotPicker from "@/components/champion/SlotPicker";
import ShowMore from "@/components/champion/ShowMore";
import { ItemsViewToggle, LazyItems, LazyMates } from "@/components/champion/LazyLists";
import { MATES_FIRST } from "@/lib/champion-lists";
import SimTag from "@/components/champion/SimTag";
import { CUE_LABEL, signedPct, VERDICT_LABEL, type FunStyle } from "@/lib/fun-builds";
import Quests from "@/components/champion/Quests";
import AugmentTable from "@/components/champion/AugmentTable";
import { augmentContext } from "@/lib/augment-context";
import SectionRail from "@/components/champion/SectionRail";
import Fold from "@/components/champion/Fold";
import HowRankings from "@/components/HowRankings";
import coreStrictness from "@/data/core-strictness.json";
import { critSellRanks } from "@/lib/crit-sell";
import { BaseStatsTable, MayhemChanges } from "@/components/champion/Details";
import {
  fillEstimated,
  fillGames,
  fillSpells,
  type SpellRow,
} from "@/lib/fill";
import { itemRecipe, itemTier, labelRoles, rewardItems } from "@/lib/items";
import { itemFitsStyle, rowsOfStyle, startsOfBuild } from "@/lib/build-sections";
import FollowBuild, { NoBuildData, SameForEveryBuild } from "@/components/champion/FollowBuild";
import { championAugmentStages, championEstimates } from "@/lib/estimates";
import { augmentTiers } from "@/lib/augment-tiers";
import { augmentScores, byPicks, offeredAlone, publicOrder, rankedAugments } from "@/lib/champion-augments";
import { augmentFlags } from "@/lib/augment-flags";
import { augmentTiming } from "@/lib/augment-timing";
import { championRollOdds } from "@/lib/roll-odds";
import { augmentRealItems } from "@/lib/augment-real-items";
import { championPairOdds } from "@/lib/champion-pair-odds";
import StyleTabs, { type BuildTab } from "@/components/champion/StyleTabs";
import TipButton, { Mark, type TipPart } from "@/components/TipButton";
import { unlocksFor } from "@/lib/unlocks";
import { tiedWith } from "@/lib/build-plan";
import { CARD_GAP_TEXT, cardGaps, cardRowIndex, type CardGap } from "@/lib/card-vs-table";
import { mustHave } from "@/lib/engine/build-engine";
import { DeepScoreInline } from "@/components/DeepScore";
import championIds from "@/data/champion-ids.json";
import augmentNames from "@/data/augment-names.json";
import descriptions from "@/data/descriptions.json";
import "../champion-page.css";
import { patchName } from "@/lib/patch-name";
import BestUpgrades, { Headliners } from "@/components/champion/BestUpgrades";
import { kitInteractions } from "@/lib/kit-interactions";
import { championHeadliners, championUpgrades } from "@/lib/champion-upgrades";
import { publicPair } from "@/lib/synergy-picks";
import { SIMULATOR_IN_STATS } from "@/lib/sim-policy";
import { augmentBuilds, buildChangers, CHANGES_BUILD } from "@/lib/augment-builds";
import AugmentBuildPicker from "@/components/champion/AugmentBuildPicker";
import CritPicker from "@/components/champion/CritPicker";
import { critPool } from "@/lib/crit-amounts";
import { damageTypes } from "@/lib/damage-types";
import { augmentSynergy } from "@/lib/augment-synergy";
import { projectedTabs } from "@/lib/tab-labels";
import { nicheNeeds, projectedNeeds, type TabNeeds } from "@/lib/tab-augments";
import { tabShares } from "@/lib/tab-shares";
import { LOW_GAMES } from "@/lib/build-badges";

const AUG_NAMES = augmentNames as Record<string, string>;
/** Weapon of Destiny's augment id: its row carries the champion's best Weapon item (lib/weapon-of-destiny.ts). */
const WEAPON_OF_DESTINY_ID = 3081;
/** "Same as the main build" (Nico 2026-12-05): a section with no data of its own for a build tab says so with an icon. */
const SAME_PARTS = [{ t: "Same as the main build: the stats don't split this by build." }];
/** Archmage (lib/archmage-route.ts). */
const ARCHMAGE_ID = 2087;
const AUG_DESC = (descriptions as { augments: Record<string, string> }).augments;

// A typical game's estimated numbers, in this order, with how each one is written.
const PROFILE: [string, string, (v: number) => string][] = [
  ["kills", "Kills", (v) => v.toFixed(1)],
  ["deaths", "Deaths", (v) => v.toFixed(1)],
  ["assists", "Assists", (v) => v.toFixed(1)],
  ["multikills", "Multikills", (v) => v.toFixed(1)],
  [
    "damage_per_min",
    "Damage per minute",
    (v) => Math.round(v).toLocaleString("en-US"),
  ],
  [
    "taken_per_min",
    "Damage taken per minute",
    (v) => Math.round(v).toLocaleString("en-US"),
  ],
  [
    "mitigated_per_min",
    "Damage mitigated per minute",
    (v) => Math.round(v).toLocaleString("en-US"),
  ],
  [
    "heal_per_min",
    "Healing per minute",
    (v) => Math.round(v).toLocaleString("en-US"),
  ],
  [
    "gold_per_min",
    "Gold per minute",
    (v) => Math.round(v).toLocaleString("en-US"),
  ],
  ["cc_seconds", "Crowd control seconds", (v) => v.toFixed(1)],
  [
    "turret_damage",
    "Turret damage",
    (v) => Math.round(v).toLocaleString("en-US"),
  ],
  ["cs", "CS", (v) => Math.round(v).toLocaleString("en-US")],
  ["largest_spree", "Largest killing spree", (v) => v.toFixed(1)],
  // Game length is only a rough estimate, so it shows as a band, never a number.
  ["game_minutes", "Game length", () => ""],
];
const LENGTH_BAND = {
  high: "Longer than usual",
  average: "Usual length",
  low: "Shorter than usual",
};
// Simulated early, mid and late game strength (data/estimates/power_curve.json).
const STAGE_LABEL = { early: "Early game", mid: "Mid game", late: "Late game" };
const scalingNote = (s: number) =>
  s >= 0.5
    ? "Grows stronger as the game goes on."
    : s <= -0.5
      ? "Strongest early, falls off later."
      : "About as strong all game.";
const BAND = {
  high: "Above average",
  average: "Average",
  low: "Below average",
};
// How far the champion sits from the average on a performance tile: points of share, or seconds dead.
const vsAvg = (key: string, d: number) =>
  key === "dead"
    ? `${d > 0 ? "+" : ""}${Math.round(d)} s`
    : `${d > 0 ? "+" : ""}${(d * 100).toFixed(1)} pts`;

// Build lists rank by DeepScore against the champion's other builds in the same list.
// DeepScore ranks these lists; it rewards a win rate above the champion's own, so the win rate boost sits beside it.
const SCORED_COLS = ["DeepScore", "Win rate boost", "Win rate", "Pick rate"];
function ScoredCells({ r }: { r: ItemRow }) {
  return (
    <>
      <div className="cp-cell">
        {r.deepScore !== undefined ? (
          <DeepScore value={r.deepScore} edge={r.deepEdge} help={BUILD_DEEPSCORE_HELP} />
        ) : (
          <b>–</b>
        )}
      </div>
      <Cell value={signed(r.lift)} label="Win rate boost" tone={tone(r.lift)} />
      <Cell value={<WinRate p={r.winRate} n={r.games} />} label="Win rate" />
      <Cell value={pct(r.pickRate)} label="Pick rate" />
    </>
  );
}

// Build styles from data/estimates/build_archetypes.json (the card's build tabs).
// The crit sell row (buildPlan): what it says, and its hover (Nico 2026-12-04: "make more clear").
const CRIT_SELL_WHY = "Sell in this order, left first, for a non-crit item";
const CRIT_SELL_HELP =
  "Crit chance stops at 100%, so extra crit is wasted. If augments or Stat Anvils push you past 100%, sell crit items in this order, left first, and buy a non-crit item instead. From the simulator.";
/** How often a game offers both augments of a pair: two cards and the chance, the formula on hover or tap. */
function PairOdds({ p, className = "cp-pair-odds" }: { p: number | null; className?: string }) {
  if (p == null) return null;
  // One decimal under 10%: most pairs land between 1% and 3%, and whole percents made them all look the same.
  const n = p < 0.001 ? "<0.1%" : p < 0.1 ? `${(p * 100).toFixed(1)}%` : `${Math.round(p * 100)}%`;
  return (
    <TipButton
      className={className}
      parts={[
        { t: "Both offered in one game: {n}", v: { n } },
        { t: "Estimated: the chance two of your four augment picks show one each, using every reroll, from this champion's augment pool and how often each pick is of each rarity." },
      ]}
    >
      <svg viewBox="0 0 20 16" width="18" height="15" aria-hidden="true">
        <rect x="1.5" y="3" width="8" height="11" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.4" transform="rotate(-10 5.5 8.5)" />
        <rect x="10" y="2" width="8" height="11" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.4" transform="rotate(8 14 7.5)" />
      </svg>
      <b>{n}</b>
    </TipButton>
  );
}

// One page per champion, so each can be found in search. Laid out like a stat site's champion page: a header
// with the headline numbers, then a summary card (best build, skill order), ranked tables in the middle and
// section links on the right. Every table runs on the live patch's numbers (lib/champion-page.ts).

export const dynamicParams = false;
export const generateStaticParams = () =>
  championAliases().map((alias) => ({ alias }));

// "Usually finished by" stays off (champion review 2026-11-24, G2): data/estimates/build.py times the feed's old 3-item
// core, not the core shown above it, and runs about 2 minutes early against real lobby timelines (1st/2nd/3rd
// legendary 2.2/5.7/9.2 min estimated vs 3.8/8.1/11.9 real median). Turn back on once it times the shown core from
// real purchase timelines.
const SHOW_ITEM_TIMING = false;
const NS = "champions";
// The most augment synergies the panel shows (Nico 2026-11-24: a few good ones, not dozens).
const SYNERGY_SHOWN = 6;
// All items: an item built on the previous patch that this patch doesn't have enough games for yet.
const EARLIER_HELP = "Built on the previous patch; not enough games on this patch yet, so it has no DeepScore.";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ alias: string }>;
}): Promise<Metadata> {
  const c = championSummary((await params).alias);
  if (!c) return {};
  const stats =
    c.winRate !== undefined
      ? ` ${c.tier} tier, ${pct(c.winRate)} win rate on patch ${patchName(c.patch)}.`
      : "";
  // The page's order: by DeepScore, or most picked first in the public pick rate view (lib/augment-policy.ts).
  const best = [...rankedAugments(c.alias)]
    .sort(SHOW_AUGMENT_SCORES ? () => 0 : byPicks)
    .filter((a) => offeredAlone(a.id) && !a.projected)
    .slice(0, 3);
  const augs = best.length
    ? ` ${SHOW_AUGMENT_SCORES ? "Best" : "Most picked"} augments: ${best.map((a) => a.name).join(", ")}.`
    : "";
  const meta = pageMeta(
    `/champions/${c.alias}`,
    `${c.name} ARAM Mayhem Build & Augments`,
    `${c.name} in ARAM Mayhem:${stats}${augs}`,
  );
  if (c.splash) {
    const image = { url: c.splash, width: 1215, height: 717, alt: c.name };
    meta.openGraph = { ...meta.openGraph, images: [image] };
    meta.twitter = { ...meta.twitter, images: [c.splash] };
  }
  return meta;
}

// The section links, in page order.
// What a player checks mid-match comes first; stats and graphs follow, with base stats last.
// One link per section, named for what a player looks for (Nico, 2026-11-20: "Builds" hid the items).
const SPOTS = [
  { id: "augments", label: "Augments" },
  { id: "headliners", label: "Special augment choices" },
  { id: "combos", label: "Augment synergies" },
  { id: "builds", label: "Items" },
  { id: "spells", label: "Spells and skills" },
  { id: "teammates", label: "Teammates" },
  { id: "playstyle", label: "Playstyle" },
  { id: "performance", label: "Stats" },
];

/** D tier on the DeepScore scale; spell pairs there get the Avoid tag (AvoidTag.tsx). */
const isDTier = (ds?: number) => ds !== undefined && tierOfScore(ds) === "D";

function Spells({ r }: { r: SpellRow }) {
  return (
    <span className="cp-icons">
      {r.spells.map((s) => (
        <img
          key={s.id}
          className="cp-icon"
          src={s.icon}
          alt={s.name}
          title={s.name}
          width={36}
          height={36}
          loading="lazy"
        />
      ))}
    </span>
  );
}

/** Win rate, pick rate and win rate boost, or just pick rate and games for estimated spells. */
// A rare leading pair: its pick rate in amber with the reason on hover or tap, in place of a "Few players" tag
// (round 3 sweep, 2026-12-07: the tag squeezed the spell icons into a 3-line row).
function SpellCells({ r, few }: { r: SpellRow; few?: React.ComponentProps<typeof FewPickRate> }) {
  const pick = few ? <FewPickRate {...few} /> : pct(r.pickRate);
  return r.estimated ? (
    <>
      <Cell value={pick} label="Pick rate" />
      <Cell value={r.games.toLocaleString("en-US")} label="Games" />
    </>
  ) : (
    <>
      <Cell value={<WinRate p={r.winRate} n={r.games} />} label="Win rate" />
      <Cell value={pick} label="Pick rate" />
      <Cell value={signed(r.lift)} label="Win rate boost" tone={tone(r.lift)} />
    </>
  );
}

function NotYet({ text }: { text: string }) {
  return (
    <div className="cp-empty">
      <span className="cp-ghost" aria-hidden="true">
        <span />
        <span />
      </span>
      <p>
        <b>
          <T ns={NS}>Not enough games yet.</T>
        </b>{" "}
        <T ns={NS}>{text}</T>
      </p>
    </div>
  );
}

export default async function ChampionPage({
  params,
}: {
  params: Promise<{ alias: string }>;
}) {
  const alias = (await params).alias;
  const c = championSummary(alias);
  const p = championPage(alias);
  const est = championEstimates(
    (championIds as Record<string, number>)[alias] ?? -1,
  );
  if (!c || !p) notFound();
  const all = champList();
  const info = p.itemInfo;
  // Simulator-made panels stay off while the Simulator is a fun tool only (lib/sim-policy.ts).
  const upgrades = SIMULATOR_IN_STATS ? championUpgrades(c.alias) : null;
  const headliners = championHeadliners(c.alias);
  const augBuilds = SIMULATOR_IN_STATS ? augmentBuilds(c.alias) : null;
  const changers = SIMULATOR_IN_STATS ? buildChangers(c.alias) : new Set<number>();
  const bestCore = p.core[0]; // the lists rank by DeepScore, which already trusts rare builds less
  const isBootsId = (i: number) => itemTier(i) === "boots";
  // A card path's numbers (lib/card-vs-table.ts): its Full builds row's where the table holds its six items, so the card
  // and its starred row read the same; else its core's, the numbers it was picked on.
  const cardNumbers = (core: ItemRow): ItemRow => {
    const own = p.full[cardRowIndex(core, p.full, isBootsId)];
    return own ? { ...core, winRate: own.winRate, pickRate: own.pickRate, lift: own.lift, games: own.games, pooled: own.pooled, deepScore: own.deepScore } : core;
  };
  // The card's build plan for one core: the core in buying order, the rest of the usual build, the parts to rush,
  // then the crit sell order. One per style tab when the champion has two real styles. Situational items left the card
  // (Nico 2026-12-11): the items an augment or an enemy lineup calls for carry a marker in All items instead.
  // The full-build item that goes before the core: a first-buy item when the core has none (first-buys.ts).
  const buildPlan = (
    core: ItemRow,
    rush: number[],
    // The card's build-style tab, for the crit picker (null on a card without tabs).
    tab: number | null = null,
    // start: the starter, in a small box that opens the path (Nico 2026-12-05: no separate Starter items tile).
    // sim: the simulator's gain
    // when this is a style tab's simulator path (styleTabSim, lib/champion-page.ts); projected: that path real games
    // can't test yet (it sits behind the tab's toggle, never as the default).
    // unlocks: a niche or played-style tab's "Unlocks with" augments (lib/unlocks.ts), with the tab's and the
    // recommended build's DeepScores for the hover.
    opts: { start?: ItemRow | null; sim?: number; projected?: boolean; unlocks?: { list: { augment: number; sim: number }[]; score?: number; main?: number } } = {},
  ) => {
    const lead = leadOf(core);
    const path = pathOf(core);
    // Past 100% crit, which crit item to sell first (lib/crit-sell.ts, Nico 2026-12-04): a crit icon beside the title,
    // not numbers on the path (Nico: the numbers confused readers who don't know the tool).
    // The rush parts build the core's first item; when that item also opens the path, "Rush" only repeated it.
    const firstParts = new Set((itemRecipe(path.find((x) => itemTier(x.id) !== "boots")?.id ?? -1)?.from ?? []).map((i) => i % 10000));
    const rushParts = rush.filter((id) => !firstParts.has(id % 10000));
    const sellN = critSellRanks(c.alias, path.map((x) => x.id));
    const sellOrder = [...sellN].sort((a, b) => a[1] - b[1]).map(([id]) => id);
    const pathList = (
        <ol className="cp-icons cp-buy-order">
          {/* A first-buy item (Hubris, Heartsteel...: 80%+ of buyers take it first) leads the path, before the core, as in
              the apps (lib/engine/first-buys.ts, Nico 2026-11-27). */}
          {lead !== undefined && (
            <li className="cp-full-pick" title="Most players buy it as their first legendary">
              <ItemIcon id={lead} info={info} named />
            </li>
          )}
          {/* One path, no Core box (Nico 2026-11-28, same as the apps): the hover still says how many players finish a
              core item most of them skip (mustCore, data/estimates/core_strictness.py). */}
          {cardBuyOrder(buildOrder(core), (i) => i === core.boots).map((id) => {
            const cs = (coreStrictness as { champions: Record<string, { must: number[]; hold: Record<string, number> }> }).champions[c.alias];
            const flex = !!cs && id !== core.boots && !cs.must.includes(id % 10000);
            return (
              <li key={id} title={flex ? (cs.hold[String(id % 10000)] ? `Flexible: about ${Math.round(cs.hold[String(id % 10000)] * 100)}% of players finish it` : "Flexible: few players finish it") : undefined}>
                <ItemIcon id={id} info={info} named />
              </li>
            );
          })}
          {/* The full build (Nico, 2026-11-23): the core, then the best pick for each slot after it. */}
          {(core.full ?? []).filter((r) => r.items[0] !== lead).map((r) => (
            <li key={r.items[0]} className="cp-full-pick">
              <ItemIcon id={r.items[0]} info={info} named />
            </li>
          ))}
        </ol>
    );
    return (
    <>
      <div className="cp-best cp-best-wide">
        <h4>
          <T ns={NS}>{(core.full ?? []).length ? "Full build" : "Best core build"}</T>
          {p.coreFromEarlier && (
            <>
              {" "}
              <EstMark tip="The first items are in the order players bought them on earlier patches: this patch's numbers only list finished builds. Shown while today's builds still use these items." />
            </>
          )}
          {sellOrder.length > 0 && (
            <>
              {" "}
              <TipButton
                className="cp-crit-sell"
                parts={[{ t: "Over 100% crit" }, { t: CRIT_SELL_WHY }, sellOrder.map((id) => info[id]?.name ?? "").join(" › "), { t: CRIT_SELL_HELP }]}
              >
                <img src="/assets/ux/floatingtext/criticon.png" alt="" width={18} height={18} />
              </TipButton>
            </>
          )}
          {opts.sim !== undefined && (
            <>
              {" "}
              <Mark
                kind={opts.projected ? "estimated" : "sim"}
                parts={[
                  opts.projected
                    ? { t: "Simulator: {n}% more damage than the popular path, not tested in real games yet.", v: { n: opts.sim.toFixed(1) } }
                    : { t: "Simulator: {n}% more damage than the popular path, and real games agree.", v: { n: opts.sim.toFixed(1) } },
                ]}
              />
            </>
          )}
        </h4>
        {/* Crit from augments or Stat Anvils re-plans the path with the apps' build engine (CritPicker.tsx): only where
            the path has a crit item and the champion's pool has crit augments. */}
        <div className="cp-build-row">
        {opts.start && (
          <div className="cp-start-box">
            <span className="sr-only">
              <T ns={NS}>Starter items</T>
            </span>
            {opts.start.items.map((id, i) => (
              <ItemIcon key={i} id={id} info={info} />
            ))}
            {(!Number.isFinite(opts.start.winRate) || opts.start.estimated) && <EstMark />}
          </div>
        )}
        {critAugs.length > 0 && path.some((x) => critItems.has(x.id % 10000)) ? (
          <CritPicker alias={c.alias} tab={tab} augments={critAugs} card={path.map((x) => ({ id: x.id, name: info[x.id]?.name ?? "" }))} full={path.map((x) => x.full)}>
            {pathList}
          </CritPicker>
        ) : (
          pathList
        )}
        </div>
        <BuildWhy
          why={buildWhy(c.alias, cardBuyOrder([...buildOrder(core), ...(core.full ?? []).map((r) => r.items[0])], (i) => i === core.boots).filter((i) => i !== core.boots))}
          champion={c.name}
          championId={(championIds as Record<string, number>)[alias] ?? -1}
          items={info}
        />
        {!core.later?.length && (core.rest ?? []).length > 0 && (
          <p className="cp-rest">
            <small>
              <T ns={NS}>Then</T>
            </small>
            {core.rest!.map((id) => (
              <ItemIcon key={id} id={id} info={info} named />
            ))}
          </p>
        )}
        {/* "Rush X" only for a part rushed toward an item finished later (early Sheen on Fiora); rushing the path's own
            item said nothing the path doesn't (Nico 2026-12-05). */}
        {rushParts.length > 0 && (
          <p className="cp-rush">
            <small>
              <T ns={NS}>Rush</T>
            </small>
            {rushParts.map((id) => (
              <ItemIcon key={id} id={id} info={info} named />
            ))}
          </p>
        )}
        {/* Augments that make this style competitive with the recommended build (Nico 2026-12-05), simulator-projected. */}
        {opts.unlocks && opts.unlocks.list.length > 0 && (
          <p className="cp-rest cp-unlocks">
            <small>
              <T ns={NS}>Unlocks with</T>
            </small>
            {opts.unlocks.list.map((u) => (
              <TipButton
                key={u.augment}
                className="cp-unlock"
                parts={[
                  { augment: u.augment, en: AUG_NAMES[u.augment] ?? "" },
                  { t: "Simulator, with it: {n} against the recommended build.", v: { n: `${u.sim >= 0 ? "+" : ""}${u.sim.toFixed(1)}%` } },
                  ...(opts.unlocks!.score !== undefined && opts.unlocks!.main !== undefined
                    ? [{ t: "DeepScore {a} for this build, {b} for the recommended build.", v: { a: opts.unlocks!.score, b: opts.unlocks!.main } }]
                    : []),
                ]}
              >
                <img className="cp-icon round" src={`/icons/augments/${u.augment}.webp`} alt="" width={28} height={28} />
              </TipButton>
            ))}
          </p>
        )}
        {/* A simulator path has no real games of its own: its numbers would be the popular path's. */}
        {opts.sim === undefined && (
          <div className="cp-mini">
            {/* The card's DeepScore (site review 2026-12-12), so it reads against the Full builds table below: its own
                row's numbers where the table holds its six items (that row carries the star), else its core's. */}
            {cardNumbers(core).deepScore !== undefined && <Cell value={<DeepScoreInline value={cardNumbers(core).deepScore!} />} label="DeepScore" />}
            <RatedCells r={cardNumbers(core)} />
          </div>
        )}
        {p.buildsEstimated && (
          <small className="cp-stale">
            <T ns={NS}>{"Few games so far: estimated from earlier games and this patch's changes."}</T>
          </small>
        )}
      </div>
    </>
    );
  };
  // Augments rank by their DeepScore on this champion, the same ranking the rest of the site uses (lib/champion-augments.ts),
  // or by pick rate in the public pick rate view (lib/augment-policy.ts SHOW_AUGMENT_SCORES; the owner's table re-ranks).
  const scores = augmentScores(c.alias);
  const augOrder = publicOrder(scores);
  // The card's crit picker (buildPlan): the crit augments of the champion's pool, best first, and the crit items.
  const critAugs = critPool([...p.augments].filter((a) => offeredAlone(a.id)).sort(augOrder).map((a) => a.id)).map((id) => ({
    id,
    name: AUG_NAMES[id] ?? "",
    rarity: p.augments.find((a) => a.id === id)?.rarity ?? "",
  }));
  const critItems = new Set(Object.entries(damageTypes().items).filter(([, tags]) => tags.includes("crit")).map(([id]) => Number(id)));
  // Each augment's Tier List DeepScore across all champions, for the table's "vs all champions" marker.
  const everywhere = SHOW_AUGMENT_SCORES ? Object.fromEntries(augmentTiers().map((x) => [x.id, x.deepScore])) : undefined;
  // Each augment's share of this champion's picks at the 1st to 4th augment pick (estimated).
  const pickStages = championAugmentStages(p.augments);
  // Bait / sleeper marks (lib/augment-flags.ts): the flag only, the lift numbers are the owner's.
  const flags = augmentFlags(c.alias);
  // Roll odds (lib/roll-odds.ts): rough chance a game offers each augment, with and without rerolls.
  const roll = championRollOdds(c.alias);
  const augRows = p.augments
    .map((a) => ({
      ...a,
      ...est?.augments.get(a.id),
      // Augment win rates stay off the page while Riot's policy rules them out (lib/augment-policy.ts).
      ...(SHOW_AUGMENT_WIN_RATES ? {} : { winRate: undefined }),
      // Pooled numbers feed the two scores below and stay off the page.
      pooled: undefined,
      stages: pickStages.get(a.id),
      // The DeepScore itself is the owner's in the pick rate view (AugmentTable fetches it after sign-in).
      deepScore: SHOW_AUGMENT_SCORES ? scores.get(a.id) : undefined,
      // No games with it yet (a new patch's new augment): its DeepScore is projected, or missing where nothing projects
      // it yet (lib/champion-augments.ts).
      projected: scores.projected?.has(a.id) || scores.unscored?.has(a.id) || undefined,
      // The win rate boost and the DeepScore hover's win-rate-point lead are for the signed-in owner only (Riot's
      // developer policy, lib/owner-view.ts): AugmentTable fetches them after sign-in.
      lift: undefined,
      href: augmentHref(a.id) ?? undefined,
      desc: AUG_DESC[String(a.id)],
      changesBuild: changers.has(a.id),
      flag: flags.get(a.id),
      timing: augmentTiming(a.id),
      odds: roll.has(a.id) ? [roll.get(a.id)!.rerolls, roll.get(a.id)!.plain] as [number, number] : undefined,
    }))
    .sort(augOrder);
  // The card's picks: augments the game offers on their own (offeredAlone; Flashbang only comes with Flashy) that games
  // back (a new augment's projected DeepScore stays in the table). The table below still lists every augment.
  const offeredRows = augRows.filter((a) => offeredAlone(a.id));
  const pickRows = offeredRows.filter((a) => !a.projected);
  const synergyPairs = augmentSynergy(c.alias, augRows.map((a) => a.id));
  // The Augment synergies panel: a short, curated list (Nico 2026-11-24: "don't need as many as 32… realistic, compounding,
  // not repeated"). Confirmed-mechanic pairs that add to each other, both augments taken by at least a quarter as many of
  // this champion's players as its median augment, ranked by points times how often the two are picked; one pair per
  // reason and each augment once, at most SYNERGY_SHOWN. The full list still re-ranks augments once a visitor marks picks.
  const pickOf = new Map(augRows.map((a) => [a.id, a.pickRate ?? 0]));
  const picks = [...pickOf.values()].sort((x, y) => x - y);
  const realistic = (picks[Math.floor(picks.length / 2)] ?? 0) / 4;
  const pts = (r: (typeof synergyPairs)[number]) => (r.order ? Math.max(...r.order) : r.points);
  const seenWhy = new Set<string>();
  const seenAug = new Set<number>();
  const gains = synergyPairs
    .filter((r) => r.rule && pts(r) > 0 && (pickOf.get(r.a) ?? 0) >= realistic && (pickOf.get(r.b) ?? 0) >= realistic)
    .sort((x, y) => pts(y) * Math.sqrt((pickOf.get(y.a) ?? 0) * (pickOf.get(y.b) ?? 0)) - pts(x) * Math.sqrt((pickOf.get(x.a) ?? 0) * (pickOf.get(x.b) ?? 0)))
    .filter((r) => {
      const why = r.why ?? `${r.a}-${r.b}`;
      if (seenWhy.has(why) || seenAug.has(r.a) || seenAug.has(r.b)) return false;
      seenWhy.add(why);
      seenAug.add(r.a).add(r.b);
      return true;
    })
    .slice(0, SYNERGY_SHOWN);
  // Items with your augments: the champion's augments (offered on their own, with games) whose holders build some items
  // clearly more (lib/augment-real-items.ts), biggest change first.
  const realItems = augmentRealItems(c.alias);
  const shift = (id: number) => Math.max(...realItems[id].map((it) => it.share - it.usual));
  const augItems = pickRows
    .flatMap((a) => (realItems[a.id] ? [{ id: a.id, items: realItems[a.id] }] : []))
    .sort((x, y) => shift(y.id) - shift(x.id));
  const interactions = kitInteractions(c.alias, p.augments);
  const bestStart = p.cardStart;
  // Skill orders: real level-ups ranked by DeepScore (lib/skill-orders.ts), best first.
  const bestSkill = p.skills[0] ?? null;
  // Nico's per-champion order (lib/augment-skills.ts) replaces the best order on the cards; it has no stats of its own.
  const pinnedSkill = CHAMPION_SKILLS[c.alias] ?? null;
  // Nico's split (Katarina: Q to 3, then max E), shown before the order.
  const skillSplit = championSplit(c.alias);
  const detail = detailDate();
  const rawSpells = fillSpells(c.alias, c.winRate ?? 0.5);
  const spellsEstimated = rawSpells.some((r) => r.estimated);
  // Spell pairs rank by DeepScore like the build lists. Estimated spells have no win rate, so they keep
  // their most-picked-first order.
  // A pair goes above the most-played one only when enough real games put it clearly ahead (spellOrder), so a pair a
  // handful of players take can't top the card on a lucky win rate (Ghost + Clarity over Flash + Ghost on Ashe).
  const spells = spellsEstimated ? rawSpells : spellOrder(scoreRows(rawSpells, FIT.items, { bound: true }));
  const bestSpells = spells[0];
  // The champion's own reason for its rare leading pair (lib/rare-spells.ts); other rows keep the generic line.
  const spellWhyOf = (r: (typeof spells)[number]) =>
    r === bestSpells ? { spellWhy: rareSpellWhy(c.alias, r.spells.map((s) => s.id)), champion: { alias: c.alias, name: c.name } } : {};
  const games = fillGames()?.[c.alias];
  const gamesEstimated = fillEstimated();
  const perfOf = (axes: RadarAxis[]) => {
    const radar = new Map(axes.map((a) => [a.key, a]));
    return (
      // Win rate and pick rate left the tiles (2026-12-06 dedupe): the header shows both over the same patches.
      ["damage", "tank", "kp", "dead"] as const
    ).flatMap((k) => (radar.get(k) ? [radar.get(k)!] : []));
  };
  const perf = perfOf(c.radar);
  // The chance a game offers both augments of a pair (lib/pair-odds.ts), for Augment synergies and the Hybrid tabs.
  const pairOdds = championPairOdds(c.alias);
  // A row holding an item only an augment hands out is tagged. (The Adjusted / Raw switch left 2026-11-24: no list held
  // such a row, and its expected win rates moved rows with thousands of games; the lists show the real numbers.)
  const rewards = rewardItems();
  const augItem = (r: ItemRow) => r.items.some((id) => rewards.has(id));
  const augTag = (r: ItemRow) =>
    augItem(r) ? (
      <span className="aug-item-tag">
        <T ns={NS}>Augment item</T>
      </span>
    ) : null;
  // The default card's six items in buying order, so the Full builds list reads the same way (inCardOrder).
  const cardCore = p.builds.length > 1 ? p.builds[0].core : bestCore;
  // A card's six items in buying order (another build tab's own card for its rows, FollowBuild).
  const buyOrderOf = (core: ItemRow) => cardBuyOrder([...buildOrder(core), ...(core.full ?? []).map((r) => r.items[0])], (i) => i === core.boots);
  const cardOrder = cardCore ? buyOrderOf(cardCore) : [];
  const inCardOrder = (items: number[], cardOrder0: number[] = cardOrder) => {
    const cardOrder = cardOrder0;
    // Any boots take the card's boots spot.
    const bootsAt = cardOrder.findIndex((i) => itemTier(i) === "boots");
    const at = (i: number) => {
      const k = bootsAt >= 0 && itemTier(i) === "boots" ? bootsAt : cardOrder.indexOf(i);
      return k < 0 ? cardOrder.length + items.indexOf(i) : k;
    };
    return [...items].sort((x, y) => at(x) - at(y));
  };
  // `core`: the build's first three items, its core, in one bracket (Full builds, Nico 2026-12-11).
  // `vsCard`: the row holding the card's build gets the star; a row scoring above the card says why the card passes it
  // over (site review 2026-12-12, lib/card-vs-table.ts).
  const startsByScore = [...p.starting].sort((x, y) => (y.deepScore ?? -1) - (x.deepScore ?? -1));
  const cardStartRow = bestStart ? p.starting.find((r) => [...r.items].sort().join() === [...bestStart.items].sort().join()) : undefined;
  const itemRows = (rows: typeof p.core, sep = false, core = false, vsCard?: (i: number) => { pick: boolean; boots?: boolean; start?: boolean; gaps?: CardGap[] }) =>
    rows.map((r, i) => {
      const vs = vsCard?.(i);
      return (
      <Row key={i} rank={i + 1} cols={4} className={augItem(r) ? "cp-items aug-item" : "cp-items"} cells={<ScoredCells r={r} />} pick={vs?.pick} pickLabel={vs?.start ? undefined : vs?.boots ? "The build at the top, with other boots" : "The build at the top"}>
        {core && r.items.length > 3 ? (
          <>
            <span className="cp-core-group">
              {buildOrder(r).slice(0, 3).map((id, j) => (
                <ItemIcon key={j} id={id} info={info} />
              ))}
            </span>
            {buildOrder(r).slice(3).map((id, j) => (
              <span key={j} className="cp-chain">
                <ItemIcon id={id} info={info} />
              </span>
            ))}
          </>
        ) : buildOrder(r).map((id, j) => (
          <span key={j} className="cp-chain">
            {sep && j > 0 && (
              <span className="cp-sep" aria-hidden="true">
                ›
              </span>
            )}
            <ItemIcon id={id} info={info} />
          </span>
        ))}
        {augTag(r)}
        {r.earlier ? (
          <EstMark tip={`Not in this patch's top starts: patch ${patchName(r.earlier)} numbers`} />
        ) : r.estimated && (
          <EstMark tip="From fewer games than the rest of the list" />
        )}
        {vs?.gaps && <Mark kind="why" parts={[{ t: "Scores above the build at the top, which passes it over" }, ...vs.gaps.map((g) => ({ t: CARD_GAP_TEXT[g] }))]} />}
      </Row>
      );
    });
  // Chips beside each augment's name (Nico 2026-12-11): only the listed augments' context reaches the page.
  const augCtxAll = augmentContext(c.alias);
  const augCtx = augCtxAll ? Object.fromEntries(augRows.flatMap((a) => (augCtxAll[a.id] ? [[a.id, augCtxAll[a.id]]] : []))) : undefined;

  // The card's tiles for one build (Nico, 2026-11-21: everything on the card follows the build tab). Skill order and
  // spells come champion-wide from the stats, so with several builds they say they're the same for each.
  // Augments for a style: the champion's ranking, kept to those whose build tags fit the style (estimated).
  const styleAugs = (ids: number[]) => {
    const keep = new Set(ids);
    const fit = pickRows.filter((a) => keep.has(a.id));
    return fit.length >= 3 ? fit : pickRows;
  };
  // AP Ashe with Archmage (lib/archmage-route.ts): the haste that keeps Hawkshot and R refreshing each other, the items
  // that reach it first, then the rest of the build.
  const archmageTile = (routes: NonNullable<(typeof p.builds)[number]["archmage"]>) => (
    <div className="cp-best cp-best-wide cp-archmage">
      <h4>
        <T ns={NS} v={{ augment: (AUG_NAMES[ARCHMAGE_ID] ?? "Archmage") }}>{"With {augment}"}</T>{" "}
        <EstMark />
      </h4>
      <p className="cp-same-note">
        <T ns={NS}>{"Archmage makes Hawkshot and R refresh each other. Get this much Ability Haste first (R rank 3), then finish the build."}</T>
      </p>
      {routes.map((r) => (
        <div key={r.with.join("+") || "alone"} className="cp-archmage-row">
          <span className="cp-icons">
            {[ARCHMAGE_ID, ...r.with].map((a) => (
              <img key={a} className="cp-icon round" src={`/icons/augments/${a}.webp`} alt={AUG_NAMES[a] ?? ""} title={AUG_NAMES[a] ?? ""} width={28} height={28} />
            ))}
          </span>
          <span className="cp-archmage-need">
            {r.need !== null && (r.reach ? (
              <T ns={NS} v={{ haste: r.need, rank: r.eRank }}>{"{haste} Ability Haste · Hawkshot rank {rank}"}</T>
            ) : (
              <T ns={NS} v={{ haste: r.haste, need: r.need }}>{"Items reach {haste} of the {need} Ability Haste needed."}</T>
            ))}
          </span>
          <span className="cp-icons">
            {r.items.map((id, i) => (
              <span key={i} className={i > r.routeLen ? "cp-archmage-fill" : undefined}>
                <ItemIcon id={id} info={info} />
              </span>
            ))}
          </span>
        </div>
      ))}
    </div>
  );
  // The card's own skill order tile only where it says something the hero's glance row and the Skill order table don't
  // (site sweep 2026-12-06, INTEGRATE rule: the "Best skill order" card repeated both): a style tab whose players max
  // a different order from the champion's. The champion's order, Nico's pinned order and split, and the augment orders
  // sit in the Skill order table, its matching row highlighted.
  const sameOrder = (a: string[], b: string[]) => a.join("") === b.join("");
  const skillTile = (skill: typeof bestSkill) =>
    !pinnedSkill && skill && bestSkill && !sameOrder(skill.max, bestSkill.max) && (
      <div className="cp-best cp-best-skill">
        <h4>
          <T ns={NS}>Best skill order</T> <EstMark />
        </h4>
        <Keys keys={skill.max} labels={rankUpLabels(c.alias)} />
        <div className="cp-mini">
          <SkillCells r={skill} />
        </div>
      </div>
    );
  // The card's tiles for one build, in the order Nico set (2026-12-05): the full build with its starter, then a style's
  // own skill order where it differs; the augment box follows the tabs. Summoner spells are champion-wide: the full build's
  // row opens with the pair and the Summoner spells table below highlights it (Nico 2026-12-11).
  const cardTiles = (skill: typeof bestSkill, plan: React.ReactNode, o: { ownSkill: boolean }) => (
    <>
      {plan}
      {o.ownSkill && skillTile(skill)}
    </>
  );
  // Build tabs (Nico 2026-12-04/05): one tab per build style, the main one first. Each tab opens on its DeepBuild, the
  // best path by DeepScore, with a DeepBuild | Popular toggle where players' usual path differs: on the main tab
  // DeepBuild is the page's Recommended path (p.recommended) and Popular the core as players build it; on a style tab
  // DeepBuild is the simulator's path where real games agree (styleTabSim, verdict "ship"). Where real games are too few
  // to test it ("projected"), DeepBuild stays the players' path and the simulator's sits behind a DeepBuild | Projected
  // toggle, marked estimated.
  const rec = p.recommended;
  // Tabs show the Tier List's DeepScore (Nico 2026-12-05: Braum's Recommended Tank read 35 beside his Tier List row's 38,
  // Ahri's 34 beside 63). The champion's own build reads its Tier List score (its build row's, where the Tier List splits
  // the champion); another style is scored like a Tier List build row (lib/champions.ts).
  const listed = tierListBuildScores(c.alias);
  const champScore = (style?: string | null) => (style ? listed[style] : undefined) ?? c.deepScore;
  // one function with the apps' builds[].deepScore (lib/champions.ts buildTabScores)
  const tabScore = buildTabScores(c.alias, p.builds);
  const mainScore = champScore(rec?.style ?? p.builds.find((b) => b.main)?.style ?? p.popularStyle);
  const popularOf = (x: ItemRow) => (rec && p.popular && x === p.core[0] ? p.popular : x);
  const multi = p.builds.length > 1;
  // Two cores that buy the same items in the same order (the DeepBuild | Popular toggle shows only where they differ).
  const samePath = (a: ItemRow, b: ItemRow) => pathOf(a).map((x) => x.id).join() === pathOf(b).map((x) => x.id).join();
  // A path of item ids laid onto its core row: lib/style-path.ts swapPath.
  type PathPlan = { core: ItemRow; rush: number[]; start: ItemRow | null; tab: number | null; sim?: number; projected?: boolean };
  // `main`: the tab the card opens on (Recommended's, else the first); `rec`: it holds the Recommended path.
  type TabSpec = { key: string; label: string; style: string | null; score?: number; share?: number; marks: NonNullable<BuildTab["marks"]>; skill: typeof bestSkill; ownSkill: boolean; main: boolean; rec?: boolean; variant?: number; deep: PathPlan; popular: PathPlan | null; projected?: boolean; build: (typeof p.builds)[number] | null; unlocks?: { augment: number; sim: number }[]; needs?: TabNeeds | null };
  const tabStyles = buildTabStyles(p);
  // A played variant's hover (data/estimates/played_variants.json): why it works, the simulator's numbers against the
  // same item on the usual build, and the item's real games on the champion in any build (not this exact path).
  const variantParts = (b: (typeof p.builds)[number]): TipPart[] =>
    b.variant
      ? [
          { item: b.variant, en: info[b.variant]?.name ?? "" },
          ...(b.reason ? [{ t: b.reason }] : []),
          ...(b.sim
            ? [{ t: "Simulator, 4 items: {dmg} damage and {heal} ally healing per fight, against {dmg2} and {heal2} with the same item on the champion's usual build.", v: { dmg: b.sim.damage.toLocaleString("en-US"), heal: b.sim.healing, dmg2: b.sim.vs.damage.toLocaleString("en-US"), heal2: b.sim.vs.healing } }]
            : []),
          { t: "Real games with this item on this champion, in any build (not only this path): {wr} win rate in {n} games.", v: { wr: pct(b.winRate), n: b.games.toLocaleString("en-US") } },
        ]
      : [];
  const specs: TabSpec[] = multi
    ? tabStyles.order.map((i, k) => {
        const b = p.builds[i];
        const style = tabStyles.shown[i] ?? b.style;
        // Recommended opens on the tab its items name (buildTabStyles recAt): the main tab, or Ashe's crit tab.
        const isMain = !!rec && i === tabStyles.recAt;
        const home = rec ? isMain : k === 0;
        const own = popularOf(b.core);
        const sp = isMain ? null : styleTabSim(c.alias, b);
        const ship = sp && sp.verdict === "ship" && sp.recommended.join() !== sp.popular.join() ? sp : null;
        const plain: PathPlan = { core: own, rush: b.rush, start: b.start, tab: i };
        const deep: PathPlan = isMain
          ? { core: rec!.core, rush: rec!.rush, start: rec!.start ?? bestStart, tab: 0 }
          : ship
            ? { ...plain, core: swapPath(b.core, ship.recommended), sim: ship.gain }
            : plain;
        // Niche builds are estimated; one reading above the champion's own build stands on few games (Braum's
        // enchanter build, 2.9% of his games: 63 vs Tank 38).
        const few = b.niche && (tabScore(b) ?? 0) > (mainScore ?? 0);
        // the default the card opens on (Recommended's tab, else the first), which isn't always the card-holder build
        // (Ashe's Recommended opens on crit while AP holds `main`)
        const mainBuild = p.builds[rec ? tabStyles.recAt : tabStyles.order[0]];
        const trap = isMain || b === mainBuild ? null : buildTrap(b, mainBuild, tabScore(b) ?? undefined);
        const marks: TabSpec["marks"] = [
          // a popular build that wins clearly less than the default (lib/build-traps.ts)
          ...(trap && mainBuild
            ? [
                {
                  kind: "trap",
                  parts: [
                    {
                      t: "Trap: {share} of players build this, but it wins {pts} points less than the {main} build.",
                      v: { share: `${Math.round(b.share * 100)}%`, pts: (trap.points * 100).toFixed(1), main: ARCH_LABEL[mainBuild.style] ?? mainBuild.style },
                    },
                  ],
                },
              ]
            : []),
          // what Recommended is (hidden-issue sweep 2026-12-14: it read "best by DeepScore" beside another tab scoring higher):
          // its items win the most, item for item; a tab's score rates its players' games as a whole
          ...(home ? [{ kind: "recommended", parts: [{ t: "Recommended: its items win the most, compared item by item. Tab scores rate each build's games as a whole." }] }] : []),
          // No gem marker (Nico 2026-12-11: "remove gem icon and use color on play percentage instead"): the play
          // share's colour says how few play it, and the estimated marker's tip says niche or played in words.
          ...(b.niche
            ? [
                {
                  kind: "estimated",
                  parts: [
                    b.played ? { t: "A playstyle some players build, whatever its win rate." } : { t: "Niche build: few players build it, but its items win more." },
                    { t: "Estimated", ns: "common" },
                    // a played style shows however few games it has (Nico 2026-12-06), so its hover says how many
                    ...(few || b.played ? [{ t: "Few games: its DeepScore stands on a small share of games." }] : []),
                    ...(b.played && b.games ? [{ t: "Its most bought item: {n} games on this champion.", v: { n: b.games.toLocaleString("en-US") } }] : []),
                    ...variantParts(b),
                  ],
                },
              ]
            : []),
        ];
        return {
          key: b.niche && p.builds.some((x) => !x.niche && x.style === b.style) ? `${b.style}-niche` : b.style,
          label: ARCH_LABEL[style] ?? style,
          style,
          variant: b.variant,
          score: isMain && b.main ? mainScore : tabScore(b),
          share: b.share,
          marks,
          skill: b.skills[0] ?? bestSkill,
          ownSkill: home || b.skills !== p.skills,
          main: home,
          rec: isMain,
          deep,
          // DeepBuild | Popular (Nico 2026-12-11: "toggle between recommended and popular for each build tab"): where the
          // tab's DeepBuild isn't what players build (the Recommended path, or the simulator's where real games agree),
          // Popular shows the players' own path. Where both are the same path there's nothing to switch.
          popular: (isMain || ship) && !samePath(deep.core, plain.core) ? plain : null,
          build: b,
          unlocks: b.niche ? unlocksFor(c.alias, b.style, b.triggers ?? []) : undefined,
          // "!" on a tab whose style relies on certain augments (Nico 2026-12-07; lib/tab-augments.ts)
          needs: b.niche && !isMain ? nicheNeeds(c.alias, style, b.style, b.triggers ?? []) : null,
        };
      })
    : bestCore
      ? [
          {
            key: p.popularStyle ?? rec?.style ?? "build",
            label: "",
            style: null,
            marks: [],
            skill: bestSkill,
            ownSkill: true,
            main: true,
            deep: rec
              ? { core: rec.core, rush: rec.rush, start: rec.start ?? bestStart, tab: null }
              : { core: popularOf(bestCore), rush: p.rush, start: bestStart, tab: null },
            popular: rec && !samePath(rec.core, popularOf(bestCore)) ? { core: popularOf(bestCore), rush: p.rush, start: bestStart, tab: null } : null,
            build: null,
          },
        ]
      : [];
  // The card the page opens on, against the Full builds table (lib/card-vs-table.ts): its own row, and why it passes over
  // a row scoring above it. Six-item rows only; the core table (no six-item builds) marks the card's core.
  const homeCard = (specs.find((s) => s.main) ?? specs[0])?.deep.core;
  // `card`: the card path the rows are marked against (another build tab's own; null: none, a projected tab).
  const fullVsCard = (rows: ItemRow[], six: boolean, card: ItemRow | null | undefined = homeCard) => {
    const homeCard = card;
    if (!homeCard) return undefined;
    const at = six ? cardRowIndex(homeCard, rows, isBootsId) : rows.findIndex((r) => [...r.items].sort().join() === [...homeCard.items].sort().join());
    const must = [...mustHave(c.alias)];
    const score = six ? cardNumbers(homeCard).deepScore : homeCard.deepScore;
    // a row that holds the card's items but other boots (the card picks its boots on their own)
    const boots = six && at >= 0 && cardRowIndex(homeCard, rows) !== at;
    return (i: number) => ({
      pick: i === at,
      boots: i === at && boots,
      gaps: six && i !== at && score !== undefined && (rows[i].deepScore ?? -Infinity) > score ? cardGaps(rows[i], homeCard, rows, must, isBootsId) : undefined,
    });
  };
  // The Full builds table: six-item rows (their core bracketed), else the core rows, marked against `card`.
  // Rows read in the buying order of the card they're marked against (the default tab's own; none for a projected tab).
  const fullTable = (rows: ItemRow[], card: ItemRow | null | undefined = homeCard, order: number[] | null = card === homeCard ? cardOrder : card ? buyOrderOf(card) : null) => (
    <>
      <Head what="Six items" cols={SCORED_COLS} />
      <ShowMore total={rows.length} limit={5}>
        {p.full.length
          ? itemRows(rows.map((r) => ({ ...r, items: order ? inCardOrder(r.items, order) : r.items })), false, true, fullVsCard(rows, true, card))
          : itemRows(rows, true, false, fullVsCard(rows, false, card))}
      </ShowMore>
    </>
  );
  // Items with your augments: each augment, its holders' items.
  const augItemList = (list: typeof augItems) => (
    <ShowMore total={list.length} limit={5}>
      {list.map(({ id, items }, i) => (
        <Row key={id} rank={i + 1} cols={0} cells={null}>
          <span className="cp-ai-aug">
            <img className="cp-icon round" src={`/icons/augments/${id}.webp`} alt="" width={32} height={32} loading="lazy" />
            <span className="cp-name">
              {augmentHref(id) ? (
                <Link href={augmentHref(id)!}>
                  <Name kind="augments" id={id}>
                    {AUG_NAMES[id] ?? ""}
                  </Name>
                </Link>
              ) : (
                <Name kind="augments" id={id}>
                  {AUG_NAMES[id] ?? ""}
                </Name>
              )}
            </span>
          </span>
          <span className="cp-ai-items">
            {items.map((it) => (
              <Link key={it.id} href={`/items/${it.slug}`} title={it.name}>
                <img className="cp-icon" src={it.icon} alt={it.name} width={28} height={28} loading="lazy" />
                <small>
                  <T ns={NS} v={{ pct: `${Math.round(it.share * 100)}%`, usual: `${Math.round(it.usual * 100)}%` }}>
                    {"{pct} (usually {usual})"}
                  </T>
                </small>
              </Link>
            ))}
          </span>
        </Row>
      ))}
    </ShowMore>
  );
  // Skill order's note: how many recorded players the orders shown come from.
  const skillNote = (list: typeof p.skills) => (
    <T ns={NS} v={{ n: list.reduce((t, s) => t + (s.games ?? 0), 0).toLocaleString("en-US") }}>
      {"Max order, then the most common level-by-level order. From {n} players in recorded games."}
    </T>
  );
  // Skill order rows, `mark`: the max order the card shows (starred).
  const skillList = (list: typeof p.skills, mark: string[] | null) => (
    <>
    <Head what="Max order" className="cp-skill" />
    <ShowMore total={list.length} limit={5}>
      {list.map((s, i) => (
        <Row key={i} rank={i + 1} cells={<SkillCells r={s} />} className="cp-skill" pick={!!mark && sameOrder(s.max, mark)}>
          <Keys keys={s.max} labels={rankUpLabels(c.alias)} />
          {/* "≈ #1" (site review 2026-12-12: a bare "Tied" didn't say with what), the words on hover or tap. */}
          {i > 0 && tiedWith(list[0], s) && (
            <TipButton className="cp-tied" parts={[{ t: "Tied with #1" }, { t: "Within noise of the top pick: either is fine." }]}>
              <span aria-hidden="true">≈ #1</span>
            </TipButton>
          )}
          {s.levels.length > 0 && (
            <span
              className="cp-levels"
              aria-label={s.levels.join(" ")}
            >
              {s.levels.map((k, j) => (
                <span key={j} data-k={k}>
                  {k}
                </span>
              ))}
            </span>
          )}
        </Row>
      ))}
    </ShowMore>
    </>
  );
  const planOf = (s: TabSpec, x: PathPlan) => (
    <>
      {buildPlan(x.core, x.rush, x.tab, { start: x.start, sim: x.sim, projected: x.projected, unlocks: s.unlocks && { list: s.unlocks, score: s.score, main: mainScore } })}
      {s.build?.archmage && archmageTile(s.build.archmage)}
    </>
  );
  // The champion's other playstyles (fun builds, Nico 2026-12-06: out of the Tier List's Fun builds and the page's More
  // playstyles, into the build tabs): each style no tab already covers becomes a projected tab after the real ones, with
  // the simulator's best items, augments and stat anvils and how it fares against the usual build (lib/fun-builds.ts).
  // A single build (no style of its own on the tab) stands for the style players build.
  const soleStyle = specs.length === 1 && !specs[0].style ? (rec?.style ?? p.popularStyle ?? null) : null;
  const covered = new Set<string>([...specs.flatMap((s) => (s.style ? [s.style] : [])), ...(soleStyle ? [soleStyle] : [])]);
  const funTabs = specs.length ? projectedTabs(c.alias, covered, new Set(specs.map((s) => s.key))) : [];
  // The single build gets a name and its marks once projected tabs sit beside it.
  if (funTabs.length && specs.length === 1 && !specs[0].style) {
    const style = soleStyle;
    specs[0] = { ...specs[0], label: style ? (ARCH_LABEL[style] ?? style) : "Recommended", style, score: champScore(style), marks: [{ kind: "recommended", parts: [{ t: "Recommended: its items win the most, compared item by item. Tab scores rate each build's games as a whole." }] }] };
  }
  const funPanel = (f: FunStyle) => {
    const own = { ...info, ...Object.fromEntries(f.items.flatMap((x) => (x.icon && !info[x.id] ? [[x.id, { name: x.name, icon: x.icon }]] : []))) };
    const compared = f.verdict !== "unrated";
    return (
      <>
        <div className="cp-best cp-best-wide cp-fun">
          <h4>
            <T ns={NS}>Full build</T> <Mark kind="estimated" parts={[{ t: "Projected" }, { t: "The simulator's path, not tested in real games yet." }]} />
          </h4>
          <div className="cp-build-row">
            <ol className="cp-icons cp-buy-order">
              {f.items.map((x, i) => (
                <li key={`${x.id}-${i}`}>
                  <ItemIcon id={x.id} info={own} named />
                </li>
              ))}
            </ol>
          </div>
          {/* The augments and two stat anvils the simulator gave it; names on hover, focus or tap. */}
          <p className="cp-rest cp-unlocks cp-fun-augs">
            <small>
              <T ns={NS}>Augments</T>
            </small>
            {f.augments.map((a, i) =>
              a.icon ? (
                <TipButton key={`${a.id}-${i}`} className="cp-unlock" parts={[{ augment: a.id, en: a.name }]}>
                  <img className="cp-icon round" src={a.icon} alt="" width={28} height={28} loading="lazy" />
                </TipButton>
              ) : null,
            )}
            {f.anvils.map((a, i) => (
              <TipButton key={`anvil-${i}`} className="cp-unlock cp-fun-anvil" parts={[{ t: "Anvils" }, { t: a }]}>
                <img className="cp-icon round" src={ANVIL_ICON} alt="" width={28} height={28} loading="lazy" />
              </TipButton>
            ))}
          </p>
          {/* Against the champion's usual build at its own best: the average and the best 5% of matchups. */}
          <div className="cp-mini cp-fun-nums" data-verdict={f.verdict}>
            <span className={`cp-fun-verdict fv-${f.verdict}`}>
              <T ns={NS}>{VERDICT_LABEL[f.verdict]}</T>
            </span>
            {!compared ? (
              <small>
                <T ns={NS}>{"The Simulator can't tune the usual build the same way, so there is nothing like for like to compare with"}</T>
              </small>
            ) : f.verdict === "tech" ? (
              <small>
                <T ns={NS}>Above the usual build in the simulator, not yet in real games</T>
              </small>
            ) : (
              <>
                <TipButton className="cp-fun-num" parts={[{ t: "Best matchups: the 5% of enemy teams that suit the build most." }, ...(f.cues.length ? [{ t: "Best against" }, ...f.cues.map((k) => ({ t: CUE_LABEL[k] ?? k }))] : [])]}>
                  <b className={f.best > 0 ? "up" : undefined}>{signedPct(f.best)}</b> <small><T ns={NS}>best matchups</T></small>
                </TipButton>
                <span className="cp-fun-num">
                  <b className={f.mean < 0 ? "down" : "up"}>{signedPct(f.mean)}</b> <small><T ns={NS}>average</T></small>
                </span>
              </>
            )}
          </div>
        </div>
        {f.combo && f.synergy != null && (
          // Hybrid playstyle (research/augment-pairs): the pair it is built around, what the pair adds beyond the two
          // alone (simulated, scaled to what real games show), how often a game offers both, and the build with only one.
          <div className="cp-mini cp-fun-nums cp-fun-combo">
            <small>
              <T ns={NS}>Built around</T>
            </small>
            {f.combo.map((a) =>
              a.icon ? (
                <TipButton key={a.id} className="cp-unlock" parts={[{ augment: a.id, en: a.name }]}>
                  <img className="cp-icon round" src={a.icon} alt="" width={28} height={28} loading="lazy" />
                </TipButton>
              ) : null,
            )}
            <TipButton className="cp-fun-num" parts={[{ t: "What the two augments add together beyond each alone: simulated, scaled down to what real games show." }]}>
              <b className="up">+{f.synergyLow ?? f.synergy}%</b> <small><T ns={NS}>Synergy</T></small>
            </TipButton>
            {/* The same chance as the Augment synergies rows (lib/pair-odds.ts); the research file's own when it can't be worked out. */}
            {(() => {
              const both = f.combo.length === 2 ? (pairOdds(f.combo[0].id, f.combo[1].id) ?? f.bothOffered) : f.bothOffered;
              return both != null ? <PairOdds p={both} className="cp-fun-num cp-pair-odds" /> : null;
            })()}
            {/* Reserved: the target build for this pair (the items to aim for once both are taken) goes here. */}
            {compared &&
              f.verdict !== "tech" &&
              f.ifOnly &&
              f.combo.map((a) =>
                f.ifOnly![String(a.id)] != null ? (
                  <TipButton key={`only-${a.id}`} className="cp-fun-num" parts={[{ t: "Average with only this augment of the pair" }, { augment: a.id, en: a.name }]}>
                    <b className={f.ifOnly![String(a.id)] < 0 ? "down" : "up"}>{signedPct(f.ifOnly![String(a.id)])}</b> <small><T ns={NS}>Only</T></small>{" "}
                    {a.icon && <img className="cp-icon round" src={a.icon} alt={a.name} width={18} height={18} loading="lazy" />}
                  </TipButton>
                ) : null,
              )}
          </div>
        )}
      </>
    );
  };
  // Projected tabs' DeepScores (Nico 2026-12-06): extrapolated from the simulator against the card's own build, marked
  // estimated (lib/champions.ts projectedStyleScores).
  const refSpec = specs.find((s) => s.build?.main) ?? specs.find((s) => s.main);
  const refRows = multi
    ? p.builds.map((b) => ({ style: b.style, share: b.share, winRate: b.winRate }))
    : soleStyle && c.winRate !== undefined
      ? [{ style: soleStyle, share: 1, winRate: c.winRate }]
      : [];
  const refStyle = refSpec?.build?.style ?? soleStyle;
  const refScore = refSpec?.score;
  const funScores =
    funTabs.length && refStyle && refScore !== undefined
      ? projectedStyleScores(c.alias, refRows, { style: refStyle, score: refScore }, funTabs.filter((f) => f.verdict !== "unrated").map((f) => ({ key: f.key, mean: f.mean })))
      : {};
  // Each tab's play share by the style it displays, adding up to 100% with "Other" (lib/tab-shares.ts, Nico 2026-12-11),
  // and its games: the share of the champion's games.
  const tabSplit = multi
    ? tabShares(
        p.styleSplit,
        specs.map((s) => ({ key: s.key, style: s.style, variant: s.variant && s.build?.base ? { base: s.build.base, share: s.build.share } : undefined })),
      )
    : null;
  const tabGames = (share?: number) => (share !== undefined && games ? Math.round(share * games) : undefined);
  const buildTabs: BuildTab[] = specs.map((s) => ({
    key: s.key,
    variant: s.variant ? { id: s.variant, name: info[s.variant]?.name ?? "", icon: info[s.variant]?.icon ?? null } : undefined,
    // ?build=popular (the old Most popular tab) opens the card's own build's tab
    keys: s.main ? ["recommended", ...(!s.build || s.build.main ? ["popular"] : [])] : s.build?.main ? ["popular"] : undefined,
    label: s.label,
    style: s.style,
    score: s.score,
    share: tabSplit?.share[s.key],
    games: tabGames(tabSplit?.share[s.key]),
    few: (tabGames(tabSplit?.share[s.key]) ?? Infinity) < LOW_GAMES,
    marks: s.marks,
    needs: s.needs ?? undefined,
    panel: cardTiles(s.skill, planOf(s, s.deep), { ownSkill: s.ownSkill }),
    // ?build=popular (the old Most popular tab) opens the card's own tab on Popular
    // Every player build tab keeps the DeepBuild | Popular switch (Nico 2026-12-24: "can't toggle best and most picked
    // builds"): where most players build the DeepBuild's own path, Popular shows that same path and says so.
    popular: { key: s.main ? "popular" : undefined, ...(s.popular ? { panel: cardTiles(s.skill, planOf(s, s.popular), { ownSkill: s.ownSkill }) } : {}) },
  }));
  for (const f of funTabs)
    buildTabs.push({
      key: f.key,
      // the old "Combo" tab's links (?build=combo-<ids>) open its Hybrid tab
      keys: f.combo ? [`combo-${f.combo.map((a) => a.id).join("-")}`] : undefined,
      label: f.combo ? "Hybrid" : (ARCH_LABEL[f.style] ?? f.style),
      style: f.combo ? undefined : f.style,
      needs: projectedNeeds(c.alias, f.style, f.augments.map((a) => a.id), f.combo?.map((a) => a.id)) ?? undefined,
      score: funScores[f.key],
      projected: true,
      marks: [
        {
          kind: "estimated",
          parts: [
            { t: "Projected" },
            ...(f.combo ?? []).map((a) => ({ augment: a.id, en: a.name })),
            { t: VERDICT_LABEL[f.verdict] },
            { t: "The simulator's path, not tested in real games yet." },
            ...(funScores[f.key] !== undefined ? [{ t: "Projected DeepScore: extrapolated from the simulator against the usual build, lower confidence." }] : []),
          ],
        },
      ],
      panel: funPanel(f),
    });
  // The card's default tab (Recommended's) first, then the rest by DeepScore, highest first, projected ones in the same
  // order (Nico 2026-12-06), so a thin-sample tab with a high score never leads; a tab without a score goes last. Page
  // only: the apps keep p.builds' order.
  const openKey = specs.find((s) => s.main)?.key;
  buildTabs.sort((x, y) => Number(y.key === openKey) - Number(x.key === openKey) || (y.score ?? -1) - (x.score ?? -1));
  // The glance row follows the card's default tab: its DeepBuild path, skill order and augments.
  const first = specs.find((s) => s.main) ?? specs[0];
  const glanceSkill = first?.skill ?? bestSkill;
  const glanceAugs = multi && first?.build ? styleAugs(first.build.augments) : pickRows;
  const glancePath = first ? pathOf(first.deep.core) : [];
  // The sections under the card follow its open build tab (FollowBuild; Nico 2026-12-24: "changing champ build on page
  // should change rest of page"): each tab but the default, with the style its tab names, its player build (none for a
  // projected tab) and its card path. The page's own lists stay the default tab's view.
  const followTabs = [
    ...specs.filter((s) => s.key !== openKey).map((s) => ({ key: s.key, style: s.style ?? s.build?.style ?? null, build: s.build, card: s.deep.core as ItemRow | undefined, skill: s.skill })),
    ...funTabs.map((f) => ({ key: f.key, style: f.style as string | null, build: null, card: undefined, skill: null })),
  ];
  const followKeys = followTabs.map((t) => t.key);
  const follow = <V,>(view: (t: (typeof followTabs)[number]) => V) => Object.fromEntries(followTabs.map((t) => [t.key, view(t)])) as Record<string, V>;
  // Items read by the same roles that name the tabs (labelRoles: Mayhem-only items included, Wit's End not AP).
  // Starter items: the build's own start; Full builds: the rows its items read as; All items: its style's legendaries;
  // Items with your augments: the items of its style; Skill order: its players' own orders where it has them.
  const fullList = p.full.length ? p.full : p.core;
  const startsFor = follow((t) => (t.build ? startsOfBuild(startsByScore, t.build.start) : []));
  const fullFor = follow((t) => rowsOfStyle(fullList, t.style, labelRoles));
  const legendaryFor = follow((t) =>
    [...p.items, ...p.earlierItems].flatMap((r) => ((r.tier ?? "legendary") === "legendary" && itemFitsStyle(r.items[0], t.style, labelRoles) ? [r.items[0]] : [])),
  );
  const augItemsFor = follow((t) => augItems.map((a) => ({ ...a, items: a.items.filter((it) => itemFitsStyle(it.id, t.style, labelRoles)) })).filter((a) => a.items.length > 0));
  const skillsFor = follow((t) => (t.build && t.build.skills !== p.skills && t.build.skills.length ? t.build.skills : null));
  const sameSkillKeys = followKeys.filter((k) => !skillsFor[k]);
  // The card's augment box (Nico 2026-12-05: the full box in place of "Best augments", compact, filters folded): one for
  // every tab, keeping to the augments whose build tags fit a style tab while it is open (estimated). Each row carries its
  // kit interaction (the abilities involved and why), which had a panel of its own.
  const styleFit = Object.fromEntries(
    specs.flatMap((s) => {
      if (!s.build || s.main) return [];
      const keep = new Set(s.build.augments);
      const ids = offeredRows.filter((a) => keep.has(a.id)).map((a) => a.id);
      return ids.length >= 3 ? [[s.key, ids]] : [];
    }),
  );
  const kitByAug: Record<number, { keys: string[]; text: string; confirmed: boolean }[]> = {};
  for (const k of interactions) (kitByAug[k.augment] ??= []).push({ keys: k.keys, text: k.text, confirmed: !!k.confirmed });
  const cardAugments = p.augments.length > 0 && (
    <div className="cp-best cp-aug-box" id="augments">
      <h4>
        <T ns={NS}>Augments</T> <span className="cp-count">{p.augments.length}</span>
      </h4>
      <AugmentTable rows={augRows} ctx={augCtx} champion={c.alias} synergy={synergyPairs.map(publicPair)} everywhere={everywhere} patch={patchName(c.patch)} compact fit={styleFit} kit={kitByAug} destiny={headliners?.destiny ? { augment: WEAPON_OF_DESTINY_ID, item: { id: headliners.destiny.item.id, name: headliners.destiny.item.name, icon: headliners.destiny.item.icon } } : undefined} />
    </div>
  );
  const matches = matchesByPatch();

  return (
    <>
      <Breadcrumbs
        trail={[
          ["Champions", "/champions"],
          [c.name, `/champions/${c.alias}`],
        ]}
      />
      {/* The colour sample only needs a few pixels, so it reads the small tile when there is one. */}
      <SplashAccent src={c.splashSmall ?? c.splash} />
      {/* The header's background is a glow in the champion's own colour (SplashAccent), not the splash: the splash
          repeated the icon beside it (Nico 2026-11-24), and it was the page's heaviest image. */}
      <section className="champ-hero cp-hero cp-hero-glow">
        {/* No previous / next champion links (Nico 2026-11-24: alphabetical neighbours aren't useful). */}
        <div className="champ-steps">
          <span className="eyebrow">
            <Link href="/tier-list">
              <T>Tier List</T>
            </Link>
            {detail && (
              <>
                {" · "}
                <T>Builds and augments from games up to</T> <LocalDate iso={detail.toISOString()} />
              </>
            )}
          </span>
        </div>
        <div className="cp-title">
          <img
            className="champ-hero-icon"
            src={`/icons/champions/${c.alias}.webp`}
            alt=""
            width={80}
            height={80}
          />
          <div>
            <h1>
              <Name kind="champions" id={c.alias}>
                {c.name}
              </Name>{" "}
              <span className="champ-hero-sub">
                <T ns={NS}>ARAM Mayhem build</T>
              </span>
            </h1>
          </div>
          {c.tier && (
            <TfTier
              alias={c.alias}
              patches={c.patches}
              matches={matches}
            >
              <span className={`cp-tier chip tier-${c.tier.toLowerCase()}`} title="Tier">
                {c.tier}
              </span>
            </TfTier>
          )}
        </div>
        {c.winRate !== undefined && (
          <TfStrip
            alias={c.alias}
            patches={c.patches}
            matches={matches}
          >
                <div className="cp-strip">
                <Cell
                  value={<WinRate p={c.winRate} n={c.games} />}
                  label="Win rate"
                  tone={
                    c.winRate >= 0.52
                      ? "up"
                      : c.winRate <= 0.48
                        ? "down"
                        : undefined
                  }
                />
                {c.change !== null && (
                  <div className="cp-cell">
                    <b className={tone(c.change)}>{signed(c.change)}</b>
                    <small>
                      <T ns={NS} v={{ patch: patchName(c.prev) }}>
                        {"since {patch}"}
                      </T>
                    </small>
                  </div>
                )}
                <Cell value={pct(c.pickRate ?? 0)} label="Pick rate" />
                {games !== undefined && (
                  <Cell
                    value={`${gamesEstimated ? "~" : ""}${games.toLocaleString("en-US")}`}
                    label="Games"
                  />
                )}
                <div className="cp-cell">
                  <b>#{c.rank}</b>
                  <small>
                    <T ns={NS} v={{ n: c.of }}>
                      {"of {n} by DeepScore"}
                    </T>
                  </small>
                </div>
              </div>
          </TfStrip>
        )}
        {/* The champion's build at a glance (Nico 2026-12-11, iPhone Duo pass: "make the top card intuitive"): the six
            items in buying order first, then the summoner spells, the top augments and the skill order. Icons only;
            the card below has the detail (and the starter). */}
        {(glancePath.length > 0 || augRows.length > 0 || glanceSkill || pinnedSkill) && (
          <a className="cp-glance" href="#build" aria-label="Build at a glance">
            {glancePath.length > 0 && (
              <span className="cp-glance-part cp-glance-items">
                {glancePath.slice(0, 6).map((x) => (
                  <ItemIcon key={x.id} id={x.id} info={info} />
                ))}
              </span>
            )}
            {bestSpells && (
              <span className="cp-glance-part cp-glance-spells">
                {bestSpells.spells.map((sp) => (
                  <img key={sp.id} className="cp-icon" src={sp.icon} alt={sp.name} title={sp.name} width={28} height={28} />
                ))}
              </span>
            )}
            {glanceAugs.length > 0 && (
              <span className="cp-glance-part">
                {glanceAugs.slice(0, 4).map((a) => (
                  <img key={a.id} className={`cp-icon round rarity-${a.rarity}`} src={`/icons/augments/${a.id}.webp`} alt={a.name} title={a.name} width={28} height={28} />
                ))}
              </span>
            )}
            {(pinnedSkill || glanceSkill) && (
              <span className="cp-glance-part">
                <Keys keys={pinnedSkill ?? glanceSkill!.max} labels={rankUpLabels(c.alias)} split={skillSplit} />
              </span>
            )}
          </a>
        )}
        <TimeframePicker patches={c.patches} buildPatches={historyPatches()} />
      </section>

      {/* Game card: everything needed for a game on one screen, in the order it comes up from champion select to
          late game (Nico, 2026-11-20). The taken-augments row (drag to replace) is planned to sit at its end. */}
      <TfCard alias={c.alias} patches={c.patches} matches={matches}>
      <section className="cp-game" id="build" aria-label="Build for your game">
          {buildTabs.length > 0 ? <StyleTabs param="build" tabs={buildTabs} open={openKey} other={tabSplit && tabSplit.other >= 0.005 ? { share: tabSplit.other, games: tabGames(tabSplit.other) } : undefined} /> : cardTiles(bestSkill, null, { ownSkill: true })}
          {cardAugments}
      </section>
      </TfCard>

      <div className="cp">

        <div className="cp-main">
          {/* Weapon of Destiny and Pentakill picks right under the card's augments, so they're quick to find in a
              Headliner game (Nico 2026-12-04, 2026-12-11); the augment synergies follow. */}
          {headliners && <Headliners h={headliners} same={multi} follow={<SameForEveryBuild others={followKeys} />} />}
          <HowRankings />
          {/* Augment synergies (Nico, 2026-11-20): pairs worth more than the sum of their parts, from confirmed
              mechanics only (augment_synergy_rules.json). Pairs of two augments that are simply strong on their own
              aren't listed, and nothing here comes from the Simulator. */}
          {gains.length ? (
            <Panel
              id="combos"
              title="Augment synergies"
              count={gains.length}
              note={<T ns={NS}>{"Augments that make each other stronger on this champion: worth more together than apart."}</T>}
            >
              <SameForEveryBuild others={followKeys} />
              <ShowMore total={gains.length} limit={5}>
                {gains.map((r, i) => (
                  <Row key={`${r.a}-${r.b}`} rank={i + 1} cols={1} cells={<PairOdds p={pairOdds(r.a, r.b)} />}>
                    {/* Why they feed each other on hover, focus or tap (Nico 2026-12-05: reasons out of the row). */}
                    <TipButton
                      className="cp-pair"
                      parts={[
                        { augment: r.a, en: AUG_NAMES[r.a] ?? "" },
                        { augment: r.b, en: AUG_NAMES[r.b] ?? "" },
                        ...(r.why ? [r.why] : []),
                        ...(r.proven ? ["Real games back it: players who take both win clearly more often than the two apart would predict."] : []),
                      ]}
                    >
                      {[r.a, r.b].map((id) => (
                        <span key={id} className="cp-pair-one">
                          <img className="cp-icon round" src={`/icons/augments/${id}.webp`} alt="" width={32} height={32} loading="lazy" />
                          <span className="cp-name">
                            <Name kind="augments" id={id}>
                              {AUG_NAMES[id] ?? ""}
                            </Name>
                          </span>
                        </span>
                      ))}
                    </TipButton>
                    {r.proven && (
                      <span className="cp-pill cp-syn up cp-proven">
                        <T ns={NS}>Proven in games</T>
                      </span>
                    )}
                  </Row>
                ))}
              </ShowMore>
            </Panel>
          ) : null}
          {upgrades && <BestUpgrades u={upgrades} />}

          <h2 className="cp-group" id="builds">
            <T ns={NS}>Items</T>
          </h2>
          {augBuilds && (
            <Panel
              id="augment-builds"
              title="Build for your augments"
              note={
                <>
                  <T ns={NS}>
                    {"The builds below are for any augments. Pick yours to see the best items with it."}
                  </T>{" "}
                  <SimTag title="Simulated: the Simulator's best items with this augment taken, compared with its best items with no augment." />
                </>
              }
            >
              <AugmentBuildPicker
                data={augBuilds}
                names={Object.fromEntries(augBuilds.builds.flatMap((b) => b.augments).map((id) => [id, AUG_NAMES[id] ?? ""]))}
                changes={CHANGES_BUILD}
              />
            </Panel>
          )}
          {/* Items with your augments (Nico 2026-12-21, idea 3 of his VOD notes): what real players who take each common
              augment build clearly more than this champion's players overall (pick shares only, lib/augment-real-items.ts). */}
          {augItems.length > 0 && (
            <Panel
              id="augment-items"
              title="Items with your augments"
              count={<FollowBuild inline fallback={augItems.length} views={follow((t) => augItemsFor[t.key].length)} />}
              note={<T ns={NS}>{"What players who take each augment build more often than this champion's players overall."}</T>}
            >
              {/* Another build tab keeps each augment's items of its style. */}
              <FollowBuild fallback={augItemList(augItems)} views={follow((t) => (augItemsFor[t.key].length ? augItemList(augItemsFor[t.key]) : <NoBuildData />))} />
            </Panel>
          )}
          {/* Situational items live in the game card only (Nico 2026-12-06: "Situational items repeated twice"): each
              situation's pick and runners-up show on its icon's hover or tap there. */}
          {/* Boots left as a panel of their own (2026-12-11): All items' Boots row holds the same list. */}
          {p.starting.length > 0 && (
            <Panel title="Starter items" count={<FollowBuild inline fallback={p.starting.length} views={follow((t) => startsFor[t.key].length)} />}>
              <FollowBuild
                fallback={
                  <>
                    <Head what="Starter items" cols={SCORED_COLS} />
                    <ShowMore total={p.starting.length} limit={5}>
                      {/* Numbers run high to low (Nico 2026-12-22: "adjust DeepScore to be descending sort so it's not
                          confusing"): the list kept the build's own start on top and starts few players buy last, so 27 of
                          28 champions had a higher number under a lower one. The star marks the build's start. */}
                      {itemRows(startsByScore, false, false, (i) => ({ pick: startsByScore[i] === cardStartRow, start: true }))}
                    </ShowMore>
                  </>
                }
                views={follow((t) =>
                  startsFor[t.key].length ? (
                    <>
                      <Head what="Starter items" cols={SCORED_COLS} />
                      {/* the build's own start, starred */}
                      {itemRows(startsFor[t.key], false, false, () => ({ pick: true, start: true }))}
                    </>
                  ) : (
                    <NoBuildData />
                  ),
                )}
              />
            </Panel>
          )}
          {(p.full.length > 0 || p.core.length > 0) && (
            <Panel
              id="core"
              title="Full builds"
              count={<FollowBuild inline fallback={fullList.length} views={follow((t) => fullFor[t.key].length)} />}
              note={
                <>
                  {/* The bracket's key: a build's first three items, its core. */}
                  {p.full.length > 0 && (
                    <span className="cp-core-key">
                      <span className="cp-core-group" aria-hidden="true" /> <T ns={NS}>Core items</T>
                    </span>
                  )}
                  {p.buildsEstimated && <> <T ns={NS}>{"Few games so far: estimated from earlier games and this patch's changes."}</T></>}
                </>
              }
            >
              {/* Each build in the card's buying order where they share items (Nico 2026-11-24: the top full build
                  read differently from the card, though the six items were the same); the rest keep their order. Core
                  item builds folded in here (Nico 2026-12-11: "remove/combine things like core and full builds"): each
                  build's first three items, its core, sit in one bracket. Another build tab keeps the rows its items
                  read as, marked against its own card path. */}
              <FollowBuild
                fallback={fullTable(fullList)}
                views={follow((t) => (fullFor[t.key].length ? fullTable(fullFor[t.key], t.card ?? null) : <NoBuildData />))}
              />
              {SHOW_ITEM_TIMING && est && est.timing.length > 0 && (
                <div className="cp-timing">
                  <small>
                    <T ns={NS}>Usually finished by</T>
                  </small>
                  {est.timing.map((t, i) => (
                    <span key={i} className="cp-chain">
                      {i > 0 && (
                        <span className="cp-sep" aria-hidden="true">
                          ›
                        </span>
                      )}
                      <ItemIcon id={t.id} info={info} />
                      <T ns={NS} v={{ n: Math.max(1, Math.round(t.minute)) }}>
                        {"{n} min"}
                      </T>
                    </span>
                  ))}
                  <EstMark />
                </div>
              )}
            </Panel>
          )}
          {p.items.length > 0 && (
            <Fold titles={["All items"]}>
              <Panel
                id="all-items"
                title="All items"
                count={p.items.length + p.earlierItems.length}
                note={
                  <T ns={NS}>
                    {
                      "Grouped by tier, best DeepScore first in each, with each item's pick rate and win rate."
                    }
                  </T>
                }
              >
                {/* Old #situational links land here: the Situational items box became notes on these tiles. */}
                <span id="situational" aria-hidden="true" />
                {/* Every item by tier, loaded when the panel comes near the screen (about a quarter of the page's elements,
                    lib/champion-lists.ts). The By buying slot lists (1 to 6, #1216: each slot's items with their share of
                    that slot's buys) are off the public page (Nico 2026-12-14): their buy counts came from the owner's
                    archived lobbies (data/estimates/item_slots.json), and he'd rather his data not appear on the public
                    site. The picker shows All only; lib/slot-options.ts slotAll still builds them for an owner view. */}
                <SlotPicker
                  all={<LazyItems alias={alias} help={ITEM_DEEPSCORE_HELP} earlierHelp={EARLIER_HELP} legendaryFor={legendaryFor} />}
                  allBar={<ItemsViewToggle />}
                  slots={[]}
                />
              </Panel>
            </Fold>
          )}

          <h2 className="cp-group" id="spells">
            <T ns={NS}>Spells and skills</T>
          </h2>
          <Panel
            title="Summoner spells"
            count={spells.length || undefined}
            note={rawSpells.length ? <EstMark /> : undefined}
          >
            <SameForEveryBuild others={followKeys} />
            {spells.length ? (
              <>
                <Head
                  what="Spells"
                  cols={spellsEstimated ? ["Pick rate", "Games"] : undefined}
                />
                <ShowMore total={spells.length} limit={5}>
                  {spells.map((r, i) => (
                    <Row
                      key={i}
                      rank={i + 1}
                      cols={spellsEstimated ? 2 : 3}
                      cells={
                        <SpellCells
                          r={r}
                          few={
                            (i === 0 ? fewPlayersSpell(r, spells, 0.25, true) : fewPlayersSpell(r, spells))
                              ? { text: pct(r.pickRate), spellPickRate: r.pickRate, spellFlash: i === 0 && r.spells.some((x) => x.id === FLASH), ...spellWhyOf(r) }
                              : undefined
                          }
                        />
                      }
                      className="cp-spell-row"
                      pick={i === 0}
                    >
                      <Spells r={r} />
                      {i === 0 && !spellsEstimated && closeCall(spells) && <CloseCall />}
                      {!r.estimated && isDTier((r as { deepScore?: number }).deepScore) && <AvoidTag />}
                    </Row>
                  ))}
                </ShowMore>
              </>
            ) : (
              <NotYet text="Spell pairs with win rate, pick rate and win rate boost appear here once enough games are in." />
            )}
          </Panel>
          {p.skills.length > 0 && (
            <Panel
              title="Skill order"
              count={<FollowBuild inline fallback={p.skills.length} views={Object.fromEntries(followTabs.flatMap((t) => (skillsFor[t.key] ? [[t.key, skillsFor[t.key]!.length]] : [])))} />}
              note={
                <>
                  {/* The orders come from the players in recorded lobbies (lib/skill-orders.ts), not the champion's
                      whole game count: say how many, so a 92% pick rate beside "Few games" reads right (sweep 2026-12-06). */}
                  {/* the players behind the list showing: the open build's own orders where it has them */}
                  <FollowBuild
                    inline
                    fallback={skillNote(p.skills)}
                    views={Object.fromEntries(followTabs.flatMap((t) => (skillsFor[t.key] ? [[t.key, skillNote(skillsFor[t.key]!)]] : [])))}
                  />
                  {" "}
                  <EstMark />
                </>
              }
            >
              {/* Nico's order (Katarina, Kayn: a split, then the max) and the orders an augment switches to; the hero's
                  glance row leads with them. */}
              {(pinnedSkill || (AUGMENT_SKILLS[c.alias] ?? []).length > 0) && (
                <div className="cp-skill-extra">
                  {pinnedSkill && (
                    <div className="cp-aug-skill cp-row-pick">
                      <PickMark />
                      {skillSplit && (
                        <T ns={NS} v={{ key: skillSplit.first, points: skillSplit.points }}>{"First {key} to {points} points, then:"}</T>
                      )}
                      <Keys keys={pinnedSkill} labels={rankUpLabels(c.alias)} />
                      {skillSplit?.weak && (
                        <small className="cp-stale-tag">
                          <T ns={NS}>Weaker evidence</T>
                        </small>
                      )}
                    </div>
                  )}
                  {(AUGMENT_SKILLS[c.alias] ?? []).map((a) => (
                    <div key={a.augment} className="cp-aug-skill">
                      <img className="cp-icon round" src={`/icons/augments/${a.augment}.webp`} alt="" width={22} height={22} />
                      <T ns={NS} v={{ augment: AUG_NAMES[a.augment] ?? "" }}>{"With {augment}"}</T>
                      <Keys keys={a.skills} labels={rankUpLabels(c.alias)} />
                    </div>
                  ))}
                </div>
              )}
              {/* Another build tab shows its players' own orders where it has them; else these, and says so. */}
              <SameForEveryBuild others={sameSkillKeys} />
              <FollowBuild
                fallback={skillList(p.skills, pinnedSkill ? null : (glanceSkill?.max ?? null))}
                views={Object.fromEntries(followTabs.flatMap((t) => (skillsFor[t.key] ? [[t.key, skillList(skillsFor[t.key]!, pinnedSkill ? null : (t.skill?.max ?? null))]] : [])))}
              />
            </Panel>
          )}

          <h2 className="cp-group" id="teammates">
            <T ns={NS}>Teammates</T>
          </h2>
          {p.mates.length > 0 ? (
            <Panel
              id="mates"
              title="Best teammates"
              count={p.mates.length}
              note={
                <>
                {multi && <Mark kind="same" parts={SAME_PARTS} />}{" "}
                <T ns="tables">
                  {
                    "How much more the pair wins than the two champions' own win rates predict, in percentage points. Above zero means they help each other. Rarely played pairs count for less, so a lucky streak can't top the list."
                  }
                </T>
                </>
              }
            >
              <Head what="Teammate" cols={["Win rate boost", "Pick rate"]} />
              {/* The page renders the first rows; the rest load on "Show all" (lib/champion-lists.ts). */}
              <ShowMore
                total={p.mates.length}
                rest={p.mates.length > MATES_FIRST && <LazyMates alias={alias} start={MATES_FIRST} />}
              >
                {p.mates.slice(0, MATES_FIRST).map((m, i) => (
                  <Row
                    key={m.id}
                    rank={i + 1}
                    cells={
                      <>
                        <Cell
                          value={<Sampled n={m.games}>{signed(m.synergy)}</Sampled>}
                          label="Win rate boost"
                          tone={tone(m.synergy)}
                        />
                        <Cell value={pct(m.pickRate)} label="Pick rate" />
                      </>
                    }
                  >
                    <RowLink className="cp-link" href={`/champions/${m.id}`}>
                      <img
                        className="cp-icon"
                        src={`/icons/champions/${m.id}.webp`}
                        alt=""
                        width={36}
                        height={36}
                        loading="lazy"
                      />
                      <span className="cp-name">
                        <NameWords kind="champions" id={m.id}>
                          {all.find((x) => x.id === m.id)?.name ?? m.id}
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
              </ShowMore>
            </Panel>
          ) : (
            <Panel title="Best teammates">
              <p className="cp-empty-line">
                <T ns={NS} v={{ n: `${(MIN_PAIR_PICK * 100).toFixed(1)}%` }}>
                  {
                    "No pair with this champion shows up in at least {n} of games yet."
                  }
                </T>
              </p>
            </Panel>
          )}
          <Quests
            alias={alias}
            names={Object.fromEntries(all.map((x) => [x.id, x.name]))}
          />

          <h2 className="cp-group" id="playstyle">
            <T ns={NS}>Playstyle</T>
          </h2>
          {/* Tags and the 3D model moved here from the header, so the top of the page is only what a game needs
              (Nico, 2026-11-20). */}
          <div className="cp-style-top">
            <ArchetypeTags names={championTags(c.alias)} info={championTagData().info} link />
            {championRatings(c.alias) && (
              <div className="cp-bars">
                <PlaystyleBars ratings={championRatings(c.alias)!} />
              </div>
            )}
            <div className="cp-model">
              <ChampionShowcase alias={c.alias} name={c.name} />
            </div>
          </div>
          <h2 className="cp-group" id="performance">
            <T ns={NS}>Stats</T>
          </h2>
          {/* Win rate by skill bracket: it sat over the augment list, which moved into the card (2026-12-05). */}
          {(() => {
            const br = championBrackets(c.alias, c.patch);
            return br ? <BracketRates rates={br.rates} borrowed={br.patch !== c.patch ? br.patch : null} /> : null;
          })()}
          {perf.length > 0 && (
            <TfPerf alias={c.alias} patches={c.patches} matches={matches}>
              <div className="cp-perf">
                {perf.map((a) => (
                  <div key={a.key}>
                    <small>
                      <T ns={NS}>{a.label}</T>
                    </small>
                    <b>{a.value.replace(/ dead$/, "")}</b>
                    <span>
                      #{a.rank}{" "}
                      <T ns={NS} v={{ n: a.of }}>
                        {"of {n}"}
                      </T>
                    </span>
                    {est?.vsAverage.has(a.key) && (
                      <em>
                        <T ns={NS} v={{ n: vsAvg(a.key, est.vsAverage.get(a.key)!) }}>
                          {"{n} vs average"}
                        </T>
                      </em>
                    )}
                  </div>
                ))}
              </div>
            </TfPerf>
          )}
          {est && (est.profile.length > 0 || est.curve) && (
            <Fold
              section="performance"
              titles={[
                ...(est.profile.length > 0 ? ["Typical game"] : []),
                ...(est.curve ? ["Early, mid and late game"] : []),
              ]}
            >
              {est.profile.length > 0 && (
                <Panel
                  title="Typical game"
                  note={<T ns={NS}>Estimated averages per game.</T>}
                >
                  <div className="cp-profile">
                    {PROFILE.map(([key, label, fmt]) => {
                      const s = est.profile.find((x) => x.key === key);
                      if (!s) return null;
                      const rough = key === "game_minutes";
                      return (
                        <div key={key} data-band={s.band}>
                          <small>
                            <T ns={NS}>{label}</T>
                          </small>
                          <b className={rough ? "cp-words" : undefined}>
                            {rough ? (
                              <T ns={NS}>{LENGTH_BAND[s.band]}</T>
                            ) : (
                              fmt(s.value)
                            )}
                          </b>
                          <span>
                            <T ns={NS}>
                              {rough ? "Rough estimate" : BAND[s.band]}
                            </T>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  {est.split && (
                    <div className="cp-split">
                      <small>
                        <T ns={NS}>Damage type</T>
                      </small>
                      <div className="cp-split-bar" aria-hidden="true">
                        {(["physical", "magic", "true"] as const).map((k) => (
                          <span
                            key={k}
                            data-k={k}
                            style={{ flexGrow: est.split![k] }}
                          />
                        ))}
                      </div>
                      <ul>
                        {(
                          [
                            ["physical", "Physical"],
                            ["magic", "Magic"],
                            ["true", "True"],
                          ] as const
                        ).map(([k, l]) => (
                          <li key={k} data-k={k}>
                            <T ns={NS}>{l}</T> {pct(est.split![k])}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </Panel>
              )}
              {SIMULATOR_IN_STATS && est.curve && (
                <Panel
                  title="Early, mid and late game"
                  note={
                    <T ns={NS}>
                      {
                        "Simulated: the champion's best build fighting a dummy at each point, compared with every other champion."
                      }
                    </T>
                  }
                >
                  <div className="cp-curve">
                    {est.curve.stages.map((st) => (
                      <div key={st.key}>
                        <small>
                          <T ns={NS}>{STAGE_LABEL[st.key]}</T>
                        </small>
                        <span className="cp-curve-bar" aria-hidden="true">
                          <span
                            style={{ width: `${Math.max(2, st.rank * 100)}%` }}
                          />
                        </span>
                        <b>
                          <T ns={NS} v={{ n: Math.round(st.rank * 100) }}>
                            {"Beats {n}%"}
                          </T>
                        </b>
                        <span>
                          <T ns={NS} v={{ level: st.level, items: st.items }}>
                            {"Level {level}, {items} items"}
                          </T>
                        </span>
                      </div>
                    ))}
                  </div>
                  <p className="cp-curve-note">
                    <T ns={NS}>{scalingNote(est.curve.scaling)}</T>
                    {est.curve.topEarly && (
                      <>
                        {" "}
                        <T ns={NS}>One of the 10 strongest early champions.</T>
                      </>
                    )}
                    {est.curve.topLate && (
                      <>
                        {" "}
                        <T ns={NS}>One of the 10 strongest late champions.</T>
                      </>
                    )}
                  </p>
                </Panel>
              )}
            </Fold>
          )}
          <WinRateChart
            id={c.alias}
            name={c.name}
            history={c.history}
            patches={c.patches}
            champions={champList()}
          />

          {/* No "More details" group (round 3 sweep, 2026-12-07: it held only the title above Base stats): Mayhem
              changes and Base stats close the Stats group; #details still lands here. The champion's title (the
              spark of Zaun) stays down here, where Nico moved it from the top card on 2026-12-05. */}
          <span id="details" aria-hidden="true" />
          {/* Builds by style left (Nico 2026-12-06: "repetitive"): each build tab already shows its style's DeepScore,
              made from the same win rate boost, and its share of games, and the tab's Full build its win rate. */}
          <MayhemChanges
            alias={c.alias}
            name={c.name}
            changes={p.changes}
            modifiers={p.modifiers}
          />
          {c.title && (
            <p className="cp-sub cp-title-line">
              <Name kind="titles" id={c.alias}>
                {c.title.charAt(0).toUpperCase() + c.title.slice(1)}
              </Name>
            </p>
          )}
          {/* Base stats close the Stats group now, so its section link opens them. */}
          {p.stats && (
            <Fold section="performance" titles={["Base stats"]}>
              <BaseStatsTable stats={p.stats} />
            </Fold>
          )}
        </div>

        <SectionRail spots={SPOTS.filter((x) => (x.id !== "headliners" || headliners) && (x.id !== "combos" || gains.length))} />
      </div>
    </>
  );
}
