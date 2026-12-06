"use client";
/* eslint-disable @next/next/no-img-element -- small local icons */

import { useEffect, useState, type ReactNode } from "react";
import { Name, T, useNames, useT } from "@/components/I18n";
import type { ChampionBuildData } from "@/lib/champion-build";
import type { CritSlot } from "@/lib/crit-build";
import { ANVIL_CRIT, AUGMENT_CRIT, critOf, MAX_AUGMENTS, MAX_SHARDS, STAT_ANVIL } from "@/lib/crit-amounts";
import { critSellRanks } from "@/lib/crit-sell";

// The card's crit picker: add crit from augments in the champion's pool and from Stat Anvil shards, and the path
// above re-plans with the apps' build engine (lib/crit-build.ts). Past 100% crit the engine keeps a crit item only
// where it still beats swapping it; swaps carry the ⇄ mark, reasons sit on hover. The engine and this champion's
// data load only once the picker opens; with no crit added the card's own path shows.

const NS = "champions";
const CRIT_ICON = "/assets/ux/floatingtext/criticon.png";
const ANVIL_ICON = "/assets/cd/latest/plugins/rcp-be-lol-game-data/global/default/assets/items/icons2d/220000_statanvil.png";

// One load per champion, shared by the card's style tabs.
const data = new Map<string, Promise<ChampionBuildData | null>>();
const load = (alias: string) => {
  let p = data.get(alias);
  if (!p) {
    p = fetch(`/data/champion-build/${alias}`)
      .then((r) => (r.ok ? (r.json() as Promise<ChampionBuildData>) : null))
      .catch(() => null);
    data.set(alias, p);
  }
  return p;
};
const engine = () => import("@/lib/crit-build");
const pctOf = (v: number) => `${Math.round(v * 100)}%`;

export default function CritPicker({
  alias,
  tab,
  augments,
  card,
  full,
  children,
}: {
  alias: string;
  /** The card's build-style tab, or null on a card without tabs. */
  tab: number | null;
  /** Crit augments of the champion's pool: id, English name and rarity. */
  augments: { id: number; name: string; rarity: string }[];
  /** The path the card shows: item id and English name, in order. */
  card: { id: number; name: string }[];
  /** Which path items are past the core (drawn like the card's). */
  full: boolean[];
  /** The card's own path. */
  children: ReactNode;
}) {
  const t = useT(NS);
  const names = useNames();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [silver, setSilver] = useState(0);
  const [gold, setGold] = useState(0);
  const [result, setResult] = useState<{ key: string; slots: CritSlot[] | null } | null>(null);
  const crit = critOf(picked, silver, gold);
  const key = crit > 0 ? `${[...picked].sort().join("-")}/${silver}/${gold}` : "";

  useEffect(() => {
    if (!key) return;
    let live = true;
    Promise.all([load(alias), engine()]).then(([d, m]) => {
      if (live && d) setResult({ key, slots: m.critPath(d, tab, card, picked, silver, gold) });
    });
    return () => {
      live = false;
    };
    // key stands for picked, silver and gold
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, alias, tab]);

  const toggle = () => {
    if (open) {
      setPicked([]);
      setSilver(0);
      setGold(0);
    } else {
      // warm up the data and the engine while the visitor picks
      void load(alias);
      void engine();
    }
    setOpen(!open);
  };
  const pick = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < MAX_AUGMENTS ? [...p, id] : p));
  // the last plan stays up while the next one loads
  const slots = key ? (result?.slots ?? null) : null;
  const itemName = (id: number, en: string) => names("items", id, en);
  const hover = (s: CritSlot) =>
    s.was
      ? t(s.cap ? "Replaces {item}: past 100% crit" : "Replaces {item}", { item: itemName(s.was.id, s.was.name) })
      : s.kept
        ? t("Kept past 100% crit: still worth it")
        : undefined;
  const anvilName = names("items", STAT_ANVIL, "Stat Bonus");
  const stepper = (tier: "Silver" | "Gold", n: number, set: (v: number) => void) => (
    <span className="cp-crit-step" role="group" aria-label={`${anvilName}: ${t(tier)} ${pctOf(ANVIL_CRIT[tier === "Silver" ? "silver" : "gold"])}`}>
      <img className={`cp-icon round cp-crit-${tier.toLowerCase()}`} src={ANVIL_ICON} alt="" width={24} height={24} loading="lazy" />
      <small>
        <T ns={NS}>{tier}</T> +{pctOf(ANVIL_CRIT[tier === "Silver" ? "silver" : "gold"])}
      </small>
      <button type="button" onClick={() => set(Math.max(0, n - 1))} disabled={n === 0} aria-label={t("Remove one")}>
        −
      </button>
      <output aria-live="polite">{n}</output>
      <button type="button" onClick={() => set(Math.min(MAX_SHARDS, n + 1))} disabled={n >= MAX_SHARDS} aria-label={t("Add one")}>
        +
      </button>
    </span>
  );

  return (
    <div className="cp-crit">
      <div className="cp-crit-bar">
        <button type="button" className="cp-crit-toggle" aria-expanded={open} onClick={toggle} title={t("Add crit from augments or Stat Anvils")}>
          <img src={CRIT_ICON} alt="" width={16} height={16} />
          <span aria-hidden="true">{open ? "−" : "+"}</span> <T ns={NS}>Crit</T>
          <span className="visually-hidden">{t("Add crit from augments or Stat Anvils")}</span>
        </button>
        {open && crit > 0 && (
          <output className="cp-crit-total" aria-live="polite">
            <T ns={NS} v={{ n: Math.round(crit * 100) }}>{"{n}% crit"}</T>
          </output>
        )}
      </div>
      {open && (
        <div className="cp-crit-panel">
          <div className="cp-crit-augs" role="group" aria-label={t("Crit augments")}>
            {augments.map((a) => (
              <button
                key={a.id}
                type="button"
                className="cp-ab-chip cp-crit-aug"
                aria-pressed={picked.includes(a.id)}
                disabled={!picked.includes(a.id) && picked.length >= MAX_AUGMENTS}
                onClick={() => pick(a.id)}
                title={`${names("augments", a.id, a.name)} +${pctOf(AUGMENT_CRIT[a.id] ?? 0)}`}
              >
                <img className={`cp-icon round${a.rarity ? ` rarity-${a.rarity}` : ""}`} src={`/icons/augments/${a.id}.webp`} alt="" width={24} height={24} loading="lazy" />
                <small aria-hidden="true">+{pctOf(AUGMENT_CRIT[a.id] ?? 0)}</small>
                <span className="visually-hidden">
                  <Name kind="augments" id={a.id}>
                    {a.name}
                  </Name>
                </span>
              </button>
            ))}
          </div>
          <div className="cp-crit-anvils">
            {stepper("Silver", silver, setSilver)}
            {stepper("Gold", gold, setGold)}
          </div>
        </div>
      )}
      {slots ? (
        <ol className="cp-icons cp-buy-order">
          {slots.map((s, i, all) => {
            const why = hover(s);
            // past 100% crit, the order to sell its crit items in (lib/crit-sell.ts); only once the picked crit reaches 100%
            const sell = crit >= 1 ? critSellRanks(alias, all.map((x) => x.id)).get(s.id) : undefined;
            const sellTip = sell ? (sell === 1 ? t("Past 100% crit, sell this one first") : t("Past 100% crit, sell order {n}", { n: sell })) : "";
            return (
              <li key={`${s.id}-${i}`} className={[full[i] ? "cp-full-pick" : "", s.was ? "cp-crit-swap" : ""].filter(Boolean).join(" ") || undefined} title={why}>
                <span className="cp-named cp-sell-wrap">
                  {s.icon && <img className="cp-icon" src={s.icon} alt={itemName(s.id, s.name)} width={36} height={36} loading="lazy" />}
                  {sell && (
                    <span className={`cp-crit-sell${sell === 1 ? " first" : ""}`} title={sellTip} aria-label={sellTip}>
                      {sell}
                    </span>
                  )}
                  <small aria-hidden="true">
                    <Name kind="items" id={s.id}>
                      {s.name}
                    </Name>
                  </small>
                </span>
                {s.was && (
                  <span className="cp-crit-mark" aria-hidden="true">
                    ⇄
                  </span>
                )}
                {why && <span className="visually-hidden">{why}</span>}
              </li>
            );
          })}
        </ol>
      ) : (
        children
      )}
    </div>
  );
}
