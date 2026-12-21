"use client";

import type { Myth, MythVerdict, Named } from "@/lib/checks";
import { patchName } from "@/lib/patch-name";
import { useNames, useT } from "./I18n";

// The Kitchen's "Myth or Real?" tab (lib/checks.ts myths): what players say, and what real games show.

const VERDICT: Record<MythVerdict, [string, string]> = {
  real: ["Real", "tag-buff"],
  small: ["Real, but small", "tag-mixed"],
  myth: ["Myth", "tag-nerf"],
  unclear: ["Not clear", ""],
};

export default function MythChecks({ myths }: { myths: Myth[] }) {
  const t = useT("checks");
  const names = useNames();
  const sign = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)}`;
  return (
    <>
      <p className="subtab-note">
        {t(
          "Player claims about augments, items and builds, checked against real games. Each check compares champions with their own average, so strong champions don't make their augments look strong. Winning together isn't proof that one causes the other.",
        )}
      </p>
      <div className="checks-list">
        {myths.map((m) => (
          <article key={m.id} className="card checks-card" id={m.id}>
            <div className="checks-head">
              <h3>{m.claim}</h3>
              <span className={`tag ${VERDICT[m.verdict][1]}`}>{t(VERDICT[m.verdict][0])}</span>
            </div>
            {(m.augments.length > 0 || m.items.length > 0) && (
              <div className="checks-things">
                {[...m.augments.map((a) => ["augments", a] as const), ...m.items.map((i) => ["items", i] as const)].map(([kind, n]) => (
                  <Thing key={`${kind}${n.id}`} n={n} name={names(kind, n.id, n.name)} />
                ))}
              </div>
            )}
            {m.champions.length > 0 && (
              <div className="checks-champs">
                {m.champions.map((c) => (
                  <a key={c.id} href={c.href ?? undefined}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img className="champ-icon" src={c.icon} alt={names("champions", c.id, c.name)} title={names("champions", c.id, c.name)} width={32} height={32} loading="lazy" />
                  </a>
                ))}
              </div>
            )}
            <p className="myth-numbers">
              {t("{n} games", { n: m.games.toLocaleString() })}
              {" · "}
              {t("patch {patch}", { patch: patchName(m.patch) })}
              {m.points && (
                <>
                  {" · "}
                  {t("{pts} win-rate points (95% range {lo} to {hi})", { pts: sign(m.points.value), lo: sign(m.points.low), hi: sign(m.points.high) })}
                </>
              )}
            </p>
          </article>
        ))}
      </div>
    </>
  );
}

function Thing({ n, name }: { n: Named; name: string }) {
  const body = (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={n.icon} alt="" width={28} height={28} loading="lazy" />
      <span>{name}</span>
    </>
  );
  return n.href ? (
    <a className="checks-thing" href={n.href}>
      {body}
    </a>
  ) : (
    <span className="checks-thing">{body}</span>
  );
}
