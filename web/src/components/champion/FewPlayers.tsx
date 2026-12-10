"use client";

import { useNames, useT } from "@/components/I18n";
import { SITUATIONS, type Situation } from "@/lib/situations";

/** Why a high-scoring item isn't in the card's build: few players buy it (Nico 2026-11-23). Tap or hover for the
 *  reason, like the DeepScore badge. */
export const FEW_PLAYERS_WHY =
  "Scores well, but few players build it (under a quarter as often as the most built item), so the build keeps to items with a real following. Small samples swing, most of all early in a patch.";

/** Why a summoner spell pair without Flash can lead with few players (Nico 2026-11-24). */
export const FEW_PLAYERS_SPELL_WHY =
  "Scores best, but only {pct} of players take this pair and it has no Flash. A small group of players can skew a win rate, so it is riskier than a Flash pair.";

/** The same for a rare leading pair with Flash (Cleanse + Flash; spell study 2026-11-28). */
export const FEW_PLAYERS_FLASH_SPELL_WHY =
  "Scores best, but only {pct} of players take this pair. A small group of players can skew a win rate, so part of its lead may be who picks it.";

/** Champion-specific reasons for a rare leading spell pair (data/estimates/rare_spell_reasons.py, Nico 2026-11-25):
 *  the kit's likely why, shown only where three patches of real games back the pair's edge. ARAM's 70 summoner spell
 *  haste puts Barrier (180 s) at about 106 s and Flash (300 s) at about 176 s. */
export const SPELL_KIT: Record<string, string> = {
  escape:
    "{name}'s {key} already does much of Flash's job, so Barrier takes the slot: in ARAM it is back about every 106 s, Flash every 176 s. Ghost covers kiting.",
  nodash:
    "{name} has no escape dash, so Ghost is how {name} keeps distance while still hitting, and Barrier is back about every 106 s in ARAM vs Flash's 176 s.",
  reach: "{name} has no dash, so Ghost is how {name} reaches targets, and Barrier is back about every 106 s in ARAM vs Flash's 176 s.",
  stick: "{name} has no long dash, so Ghost keeps {name} on targets while Mark starts fights.",
  warpath: "{name}'s passive turns bonus move speed into attack damage, so Ghost adds damage as well as speed, and Mark starts fights.",
  engage: "{name}'s {key} already moves {name} onto targets, so Flash adds less; Mark adds a second way in and Ignite adds kill pressure.",
  barrels: "{name} has no dash, so Ghost and Heal's speed move {name} between barrels and out of fights.",
};
export const SPELL_HOLDS =
  "It won {pts} pts more than {name}'s average over the last {n} patches, but only {pct} of players take it, so part of that may be who picks it.";
export const SPELL_TIE =
  "About even with the usual Flash pair on recent patches (within 1 pt), so either is fine. Only {pct} of players take this pair.";
export const SPELL_MIXED =
  "Only {pct} of players take this pair and its lead swings from patch to patch, so treat it as close to the usual Flash pair.";

/** What the page already shows that explains a tagged item (lib/champion-lists.ts, 2026-11-25). */
export const FEW_BUILD = "It belongs to the {build} build: pick that tab on the card.";
export const FEW_SITUATION = "It is a situational pick on this card ({situation}), so most players skip it in other games.";

export type SpellWhy = { verdict: "holds" | "tie" | "mixed"; template: string | null; key: string; ability: string; edge: number | null; patches: number };

/** `augment`: the augment most of its buyers take (lib/augment-swaps.ts ITEM_CHANGERS), named in the reason.
 *  `spellPickRate`: a spell pair without Flash; the reason names its pick rate. `spellWhy` + `champion` (alias, English
 *  name): the champion's own reason for that pair. */
type FewProps = {
  augment?: string;
  /** Another build tab on the card that holds the item ("Niche: Enchanter"). */
  build?: string;
  /** The card's situational list holds the item. */
  situation?: Situation;
  spellPickRate?: number;
  /** The pair has Flash: the generic reason doesn't say "no Flash". */
  spellFlash?: boolean;
  spellWhy?: SpellWhy | null;
  champion?: { alias: string; name: string };
};

function useFewWhy({ augment, build, situation, spellPickRate, spellFlash, spellWhy, champion }: FewProps): string {
  const t = useT("champions");
  const names = useNames();
  let why: string;
  if (spellPickRate !== undefined) {
    const pct = `${(spellPickRate * 100).toFixed(spellPickRate < 0.01 ? 2 : 1)}%`;
    const name = champion ? names("champions", champion.alias, champion.name) : "";
    const kit = spellWhy?.template ? SPELL_KIT[spellWhy.template] : undefined;
    const key =
      spellWhy?.key && champion ? `${spellWhy.key} (${names("abilities", `${champion.alias}.${spellWhy.key}`, spellWhy.ability)})` : "";
    if (spellWhy?.verdict === "holds" && kit && spellWhy.edge !== null)
      why = `${t(kit, { name, key })} ${t(SPELL_HOLDS, { pts: spellWhy.edge.toFixed(1), name, n: spellWhy.patches, pct })}`;
    else if (spellWhy?.verdict === "tie") why = t(SPELL_TIE, { pct });
    else if (spellWhy?.verdict === "mixed") why = t(SPELL_MIXED, { pct });
    else why = t(spellFlash ? FEW_PLAYERS_FLASH_SPELL_WHY : FEW_PLAYERS_SPELL_WHY, { pct });
  } else {
    const extra = augment
      ? t("Mostly built with {augment}.", { augment })
      : build
        ? t(FEW_BUILD, { build: t(build) })
        : situation
          ? t(FEW_SITUATION, { situation: t(SITUATIONS[situation]) })
          : "";
    why = extra ? `${t(FEW_PLAYERS_WHY)} ${extra}` : t(FEW_PLAYERS_WHY);
  }
  return why;
}

export default function FewPlayers(props: FewProps) {
  const t = useT("champions");
  const why = useFewWhy(props);
  return (
    <button type="button" className="aug-item-tag cp-few-tag" data-tip={why} aria-description={why}>
      {t("Few players")}
    </button>
  );
}

/** A rare pair's pick rate in amber (the Tier List's coloured pick rate, Nico 2026-12-05) in place of a "Few players"
 *  tag: the reason shows on hover, focus or tap and to screen readers. */
export function FewPickRate({ text, ...props }: FewProps & { text: string }) {
  const why = useFewWhy(props);
  return (
    <button type="button" className="tip-btn few-games" data-tip={why} title={why} aria-label={`${text}: ${why}`}>
      {text}
    </button>
  );
}

/** A pick rate from under 10 games (skill orders), amber with the game count on hover, focus or tap. */
export function TooFewPickRate({ text, n }: { text: string; n: number }) {
  const t = useT("tables");
  const why = `${t("Too few games")} (${n})`;
  return (
    <button type="button" className="tip-btn few-games" data-tip={why} title={why} aria-label={`${text}: ${why}`}>
      {text}
    </button>
  );
}
