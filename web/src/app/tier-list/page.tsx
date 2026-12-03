import type { Metadata } from "next";
import { pageMeta } from "@/lib/meta";
import { livePatch } from "@/lib/highlights";
import augmentNames from "@/data/augment-names.json";
import { AdvancedProvider } from "@/components/Advanced";
import ChampionTiers from "@/components/ChampionTiers";
import { tierBadges } from "@/lib/build-badges";
import { patchChanges } from "@/lib/patch-changes";
import { readRepoJson } from "@/lib/repo-data";
import type { PatchSchedule } from "@/lib/patch-schedule";
import ChampionsPanel from "@/components/ChampionsPanel";
import DuosTable from "@/components/DuosTable";
import FullTeams from "@/components/FullTeams";
import Heartsteel from "@/components/Heartsteel";
import { heartsteel } from "@/lib/heartsteel";
import { fullTeams } from "@/lib/teams";
import TeamFit from "@/components/TeamFit";
import { teamFitVersion } from "@/lib/team-fit";
import { questPairs } from "@/components/champion/Quests";
import { archetypeRows, duoVersion, hasDuos } from "@/lib/duos";
import { augmentHref, augmentPages } from "@/lib/augments";
import { augmentTiers, STYLES } from "@/lib/augment-tiers";
import AugmentTiers from "@/components/AugmentTiers";
import { augmentRows, augmentsWithoutData, type RawAugment } from "@/lib/augment-winrate";
import { SHOW_AUGMENT_WIN_RATES } from "@/lib/augment-policy";
import { AUGMENT_DEEPSCORE_HELP } from "@/lib/deepscore";
import championIds from "@/data/champion-ids.json";
import type { PatchRow, TierSplits } from "@/lib/tiers";
import Intro from "@/components/Intro";
import { T } from "@/components/I18n";
import HowRankings from "@/components/HowRankings";
import ItemIndex from "@/components/ItemIndex";
import { itemWords } from "@/lib/item-keywords";
import { PICK_TAG_SHARE } from "@/lib/augment-policy";
import { augmentStages, championAugmentReliance, itemEstimate, powerCurveLists } from "@/lib/estimates";
import { itemPages } from "@/lib/item-pages";
import { text } from "@/lib/content";
import Pending from "@/components/Pending";
import SubTabs from "@/components/SubTabs";
import HeadlinersPanel, { type HeadlinerView } from "@/components/HeadlinersPanel";
import { readRepoCsv } from "@/lib/repo-data";
import FunBuilds from "@/components/FunBuilds";
import { funBuilds } from "@/lib/fun-builds";
import { allChampionTags, championTagData } from "@/lib/champion-tags";
import { fillGames } from "@/lib/fill";
import { matchesByPatch } from "@/lib/sample";
import { patchName } from "@/lib/patch-name";
import WeaponOfDestiny from "@/components/WeaponOfDestiny";
import { bracketData } from "@/lib/brackets";
import { destinyByChampion, weaponOfDestiny } from "@/lib/weapon-of-destiny";
import Pentakill from "@/components/Pentakill";
import AugmentItems from "@/components/AugmentItems";
import { augmentItemLists } from "@/lib/augment-item-tiers";
import { pentakill } from "@/lib/pentakill";

export const metadata: Metadata = pageMeta(
  "/tier-list",
  `ARAM Mayhem Tier List${livePatch() ? `, Patch ${patchName(livePatch())}` : ""}`,
  "ARAM Mayhem champion tier list for the current patch, with augment rankings and duo synergy.",
);

const num = (v: string | undefined) => (v === undefined || v === "" ? null : Number(v));
const ALIAS = Object.fromEntries(Object.entries(championIds as Record<string, number>).map(([alias, id]) => [id, alias]));
const names = augmentNames as Record<string, string>;

// Each team quest pair once (Jinx and Ekko), for a note under the Duos list.
const teamQuests = (): [string, string, string][] =>
  questPairs("ally").flatMap((q) => (q.champion < q.partner ? [[q.champion, q.partner, q.name] as [string, string, string]] : []));

// Champions whose builds get their own rows (data/estimates/tier_splits.py), by name; only the live patch's.
const tierSplits = (live: string): TierSplits | undefined => {
  const d = readRepoJson<{ patch: string; champions: Record<string, TierSplits[string]> }>("data/estimates/tier_splits.json");
  if (!d || d.patch !== live) return undefined;
  return Object.fromEntries(Object.entries(d.champions).flatMap(([id, v]) => (ALIAS[id] ? [[ALIAS[id], v]] : [])));
};

export default function TierListPage() {
  const byPatch = readRepoCsv("data/cn/history/by_patch.csv");
  const patches = readRepoCsv("data/cn/history/patches.csv");
  const augments = augmentRows<RawAugment & Record<string, string | number | number[]>>();
  const duos = hasDuos();
  const teams = fullTeams();

  if (!byPatch || !patches?.length) {
    return (
      <>
        <Intro
          eyebrow={<T ns="tier-list">Tier List</T>}
          title={<T ns="tier-list">{text("page./tier-list.title", "Every Mayhem champion and augment, ranked.")}</T>}
        />
        <Pending pr={5}>Champion, augment and duo stats appear here once the stats data is merged:</Pending>
      </>
    );
  }

  const latest = patches.at(-1)!;
  const schedule = readRepoJson<PatchSchedule>("data/patch-schedule.json");
  const patchDay = schedule ? { schedule, changes: patchChanges() } : undefined;
  // Only the live and previous patch ship with the page; ChampionTiers loads the rest when picked.
  const recent = new Set(patches.slice(-2).map((p) => p.patch));
  const rows: PatchRow[] = byPatch
    .filter((r) => recent.has(r.patch))
    .map((r) => ({
      patch: r.patch,
      days: Number(r.days),
      name: r.name,
      win_rate: Number(r.win_rate),
      pick_rate: Number(r.pick_rate),
      damage: num(r.avg_damage_ratio),
      tank: num(r.avg_tank_ratio),
      kp: num(r.avg_participation_rate),
      dead: num(r.avg_death_time),
      augs: r.augment_ids ?? "",
    }));
  const tabs: { id: string; label: string; content: React.ReactNode; lazy?: boolean; aliases?: string[]; more?: boolean }[] = [
    {
      id: "champions",
      label: "Champions",
      content: (
        <ChampionsPanel
          solo={
            <ChampionTiers
              rows={rows}
              patches={patches.map((p) => p.patch)}
              tags={allChampionTags([...new Set(rows.map((r) => r.name))])}
              tagInfo={championTagData().info}
              games={fillGames()}
              matches={matchesByPatch()}
              scaling={Object.fromEntries([...powerCurveLists().scaling].flatMap(([id, v]) => (ALIAS[id] ? [[ALIAS[id], v]] : [])))}
              reliance={Object.fromEntries([...championAugmentReliance()].flatMap(([id, v]) => (ALIAS[id] ? [[ALIAS[id], v]] : [])))}
              brackets={bracketData()}
              patchDay={patchDay}
              splits={tierSplits(latest.patch)}
              badges={tierBadges()}
            />
          }
          duos={duos ? <DuosTable archetypes={archetypeRows()} tagInfo={championTagData().info} version={duoVersion()} quests={teamQuests()} /> : undefined}
          teams={teams.data.length ? <FullTeams data={teams.data} frontline={teams.frontline} /> : undefined}
          team={duos ? <TeamFit version={teamFitVersion()} /> : undefined}
        />
      ),
    },
  ];
  if (augments.length) {
    const graded = new Map(augmentTiers().map((a) => [a.id, a]));
    const augName = (a: Record<string, unknown>) => names[String(a.augment_id)] ?? String(a.key).replace(/^ARAM_/, "");
    // Public "Top picker": the champion who picks it most. The champion with the biggest win rate boost, and the boost
    // itself, are for the signed-in owner only (lib/owner-view.ts), so no augment win-rate points reach the page.
    const pickerById = new Map(augmentPages().map((p) => [p.id, p.pickers[0]?.id ?? null]));
    // The augment picks (1st to 4th) where a clear share of an augment's picks happen (estimated, PICK_TAG_SHARE).
    const picksAt = (id: number) =>
      (augmentStages(id)?.stages ?? []).flatMap((share, i) => (share >= PICK_TAG_SHARE ? [String(i + 1)] : []));
    const pickCol = {
      key: "picks",
      label: "Augment pick",
      format: "text" as const,
      sortable: false,
      phone: "hide" as const,
      hint: "Estimated: the augment picks (1st to 4th) where it usually shows up.",
    };
    const augCols = [
      { key: "grade", label: "Tier", format: "tier" as const, sortKey: "deepScore", hint: AUGMENT_DEEPSCORE_HELP },
      { key: "name", label: "Augment", format: "augment" as const, iconKey: "id", hrefKey: "href" },
      { key: "deepScore", label: "DeepScore", format: "deepscore" as const, hint: AUGMENT_DEEPSCORE_HELP },
      { key: "tier", label: "Rarity", format: "tier" as const, phone: "hide" as const },
      { key: "win_rate", label: "Win rate", format: "pct" as const },
      { key: "pick_rate", label: "Pick rate", format: "pct" as const, phone: "hide" as const },
    ];
    // No augment win rate column while Riot's policy rules them out (lib/augment-policy.ts).
    // DeepScore starts from the win rate boost, so the boost is shown beside it.
    const liftCol = {
      key: "lift",
      label: "Win rate boost",
      format: "pts" as const,
      hint: "Win rate minus what the champions who take it win anyway. Above zero means it helps them.",
    };
    const shownAugCols = augCols.filter((c) => SHOW_AUGMENT_WIN_RATES || c.key !== "win_rate");
    // The signed-in owner keeps the win rate column (lib/owner-view.ts fills it in after load).
    const ownerAugCols = augCols.flatMap((c) => (c.key === "deepScore" ? [c, liftCol] : [c]));
    const topPickerCol = {
      key: "best",
      label: "Top picker",
      format: "champion-icon" as const,
      sortable: false,
      hint: "The champion who picks this augment most often.",
    };
    tabs.push({
      id: "augments",
      label: "Augments",
      content: (
        <>
          <AugmentTiers
            styles={STYLES}
            columns={[...shownAugCols, pickCol]}
            // Most useful on the left: rank, DeepScore, pick rate, then the finer numbers.
            advancedColumns={[...augCols.slice(0, 3), ...(SHOW_AUGMENT_WIN_RATES ? [augCols[4]] : []), augCols[5], pickCol, topPickerCol, augCols[3]]}
            // The owner's columns add the win rate boost, how it varies by champion and the champion with the biggest boost.
            ownerColumns={[...ownerAugCols, pickCol]}
            ownerAdvancedColumns={[
              ...augCols.slice(0, 3),
              augCols[4],
              liftCol,
              {
                key: "spread",
                label: "Varies by champion",
                format: "spread" as const,
                hint: "Estimated. How far its win rate boost swings from one champion to another. High means great on some champions and weak on others.",
              },
              augCols[5],
              pickCol,
              { key: "best", label: "Best champ", format: "champion-icon", sortable: false, hint: "The champion with the highest estimated win rate boost from this augment." },
              augCols[3],
            ]}
            rows={augments
              .filter((a) => names[String(a.augment_id)] || a.key)
              .map((a) => ({
                id: Number(a.augment_id),
                href: augmentHref(Number(a.augment_id)),
                name: augName(a),
                tier: String(a.tier ?? ""),
                styles: (graded.get(Number(a.augment_id))?.styles ?? []).join(","),
                grade: graded.get(Number(a.augment_id))?.tier ?? null,
                deepScore: graded.get(Number(a.augment_id))?.deepScore ?? null,
                win_rate: SHOW_AUGMENT_WIN_RATES ? Number(a.win_rate) : (null as unknown as number),
                pick_rate: Number(a.pick_rate),
                best: pickerById.get(Number(a.augment_id)) ?? null,
                picks: picksAt(Number(a.augment_id)).join(" · ") || null,
                stages: picksAt(Number(a.augment_id)).join(","),
              }))
              // Live augments with no stats yet: listed at the bottom so every augment in the pool shows up.
              .concat(
                augmentsWithoutData()
                  .filter((a) => names[String(a.augment_id)] || a.name)
                  .map((a) => ({
                    id: a.augment_id,
                    href: augmentHref(a.augment_id),
                    name: names[String(a.augment_id)] ?? a.name,
                    tier: String(a.tier ?? ""),
                    styles: "",
                    grade: null,
                    deepScore: null,
                    win_rate: null as unknown as number,
                    pick_rate: null as unknown as number,
                    best: null,
                    picks: picksAt(a.augment_id).join(" · ") || null,
                    stages: picksAt(a.augment_id).join(","),
                  })),
              )}
            note={
              <p className="patch-note">
                <T ns="tier-list" v={{ patch: patchName(latest.patch) }}>
                  {
                    "Live patch {patch}. Each augment gets a DeepScore against the others of its rarity: 50 is average, S is 70 and up, A 59, B 44, C 32 and D below."
                  }
                </T>
                {augmentsWithoutData().length > 0 && (
                  <>
                    {" "}
                    <T ns="tier-list">Augments with no stats yet show a dash and sit at the bottom.</T>
                  </>
                )}
              </p>
            }
          />
        </>
      ),
    });
  }
  // Formerly the Items page (/items redirects here); each item keeps its own page at /items/<slug>.
  const items = itemPages().map(({ id, slug, name, icon, cost, tags, popularity, tier, deepScore }) => {
    const est = itemEstimate(id);
    return {
      id,
      slug,
      name,
      icon,
      cost,
      tags,
      popularity,
      tier,
      deepScore,
      words: itemWords(id).join(" "),
      winRate: est?.winRate ?? null,
      lift: est?.lift ?? null,
      buildShare: est?.buildShare ?? null,
      granted: est?.granted ?? false,
      slots: est?.slots ?? [],
    };
  });
  if (items.length) {
    tabs.push({
      id: "items",
      label: "Items",
      lazy: true,
      content: (
        <>
          <p className="patch-note subtab-note">
            <T ns="items">
              Pick tags to narrow the list: every tag you pick has to match. Open an item for its stats, who builds it and how much damage it adds in the
              Simulator.
            </T>
          </p>
          <ItemIndex items={items} />
        </>
      ),
    });
  }

  // Augment items (Nico 2026-11-30): the items each build-changing augment makes better, Apex Inventor first.
  const augmentItems = augmentItemLists();
  if (augmentItems.length) {
    tabs.push({ id: "augment-items", label: "Augment items", lazy: true, content: <AugmentItems lists={augmentItems} /> });
  }

  // The smaller tabs sit in the row's More list (Nico 2026-11-30).
  // Fun builds (Nico 2026-11-30): off-meta playstyles whose best 5% of simulated matchups reach the usual build.
  const fun = funBuilds();
  if (fun.length) {
    tabs.push({ id: "fun-builds", label: "Fun builds", lazy: true, more: true, content: <FunBuilds rows={fun} /> });
  }

  // Which Legendary item to make the Weapon of Destiny (gold augment), from real games with the augment (AramHex).
  // This tab and Pentakill's were Simulator-made and hidden while it is a fun tool only (lib/sim-policy.ts); since
  // AramHex (2026-11-23) both rank on real games and are back.
  // Weapon of Destiny, Pentakill and HEARTSTEEL share one Headliners tab (Nico, 2026-11-24), each behind a switch.
  const headliners: HeadlinerView[] = [];
  const destiny = weaponOfDestiny();
  if (destiny?.rows.length) {
    headliners.push({
      id: "weapon-of-destiny",
      label: "Weapon of Destiny",
      node: <WeaponOfDestiny items={destiny.rows} gold={destiny.gold} champions={destinyByChampion()} />,
    });
  }

  // Which abilities to Empower in a Pentakill game, from real games with each Empower (AramHex).
  const penta = pentakill();
  if (penta.length) {
    headliners.push({ id: "pentakill", label: "Pentakill", node: <Pentakill rows={penta} /> });
  }

  // Which HEARTSTEEL sticker is worth most to each champion, estimated by the shared build engine (lib/heartsteel.ts):
  // no game data records stickers (Nico, 2026-11-24).
  const hs = heartsteel();
  if (hs.champions.length) {
    headliners.push({ id: "heartsteel", label: "HEARTSTEEL", node: <Heartsteel champions={hs.champions} stickers={hs.stickers} /> });
  }
  if (headliners.length) {
    tabs.push({
      id: "headliners",
      label: "Headliners",
      lazy: true,
      more: true,
      aliases: headliners.map((h) => h.id),
      content: <HeadlinersPanel views={headliners} />,
    });
  }

  return (
    <AdvancedProvider>
      <Intro
        art="arambilgewater"
        eyebrow={
          <T ns="tier-list" v={{ patch: patchName(latest.patch) }}>
            {"Tier List · Patch {patch}"}
          </T>
        }
        title={<T ns="tier-list">{text("page./tier-list.title", "Every Mayhem champion and augment, ranked.")}</T>}
      >
        <T ns="tier-list" v={{ patch: patchName(latest.patch) }}>
          {"Live patch {patch} by default. Pick any patches, or all time, above the champion table."}
        </T>
      </Intro>
      <HowRankings />
      <SubTabs tabs={tabs} ns="tier-list" />
    </AdvancedProvider>
  );
}
