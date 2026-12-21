import RowLink from "@/components/RowLink";
import { signedTenths } from "@/lib/signed-tenths";
import { Name, T } from "@/components/I18n";
import { items } from "@/lib/items";
import { ARCH_LABEL } from "@/lib/build-labels";
import { readRepoJson } from "@/lib/repo-data";

// Next patch's builds (Nico 2026-12-01): every champion's own build tabs, as its champion page shows them, re-run in the
// simulator on the test server's numbers (simulator/tools/pbe_preview.py, site builds step). Only champions a test
// server change reaches are re-run; a row shows when its default build moves, or another of its tabs gains or loses
// on the default, by more than 1% and twice the seed noise. Projected: the test server can still change, and some
// Mayhem balance changes only arrive with the patch notes. PBE only: no live tab reads this file.

type VsDefault = { live: number; pbe: number; shift: number; shift_se: number; shift_counts: boolean; live_winner: string; pbe_winner: string };
type SiteBuild = { style: string; default: boolean; niche: boolean; items: number[]; change_pct?: number; change_counts?: boolean; vs_default?: VsDefault; error?: string };
type SiteCase = {
  champion: string;
  name: string;
  augment: { key: string; id: number; name: string } | null;
  builds: SiteBuild[];
  default_change_pct?: number;
  moves: boolean;
  overtakes_default: string[];
};
export type BuildPreview = { versions: { live: string; pbe: string }; site_builds?: SiteCase[] | null };

const P = ({ children, v }: { children: string; v?: Record<string, string | number> }) => (
  <T ns="pbe" v={v}>
    {children}
  </T>
);
const signed = (v: number) => signedTenths(v, "%");
// coloured by the shown value: a change that rounds to 0.0% stays plain
const tone = (v: number) => (v >= 0.05 ? "delta-up" : v <= -0.05 ? "delta-down" : "");
// A build tab's name as the champion page shows it (lib/build-labels.ts); a champion with one build has no tab name.
const Style = ({ b }: { b: SiteBuild }) =>
  b.style ? (
    <>
      {b.niche && <P>Niche:</P>} <T ns="champions">{ARCH_LABEL[b.style] ?? b.style}</T>
    </>
  ) : (
    <P>Main</P>
  );

/** The preview, only when it was built for the same live patch and test server patch the page describes. */
export function buildPreview(builds: { live: string; pbe: string }): BuildPreview | null {
  const d = readRepoJson<BuildPreview>("data/pbe/build-preview.json");
  const patch = (v: string) => String(v).split(".").slice(0, 2).join(".");
  if (!d?.site_builds || patch(d.versions.live) !== patch(builds.live) || patch(d.versions.pbe) !== patch(builds.pbe)) return null;
  return d;
}

function Line({ c, b }: { c: SiteCase; b: SiteBuild }) {
  const aug = c.augment ? <Name kind="augments" id={c.augment.id}>{c.augment.name}</Name> : null;
  if (b.default) {
    if (!b.change_counts || b.change_pct === undefined) return null;
    return (
      <span className="change">
        {aug && <>{aug}: </>}
        <P>Default build</P> <b className={tone(b.change_pct)}>{signed(b.change_pct)}</b>
      </span>
    );
  }
  const v = b.vs_default;
  // Another tab: how it moves against the default when that clears the noise, else its own change.
  if (!v?.shift_counts) {
    if (!b.change_counts || b.change_pct === undefined) return null;
    return (
      <span className="change">
        {aug && <>{aug}: </>}
        <Style b={b} />: <b className={tone(b.change_pct)}>{signed(b.change_pct)}</b>
      </span>
    );
  }
  const beats = v.pbe_winner === "this" && v.live_winner !== "this";
  return (
    <span className="change">
      {aug && <>{aug}: </>}
      <Style b={b} />:{" "}
      {beats ? <P>projected to beat the default</P> : v.shift > 0 ? <P>gains on the default</P> : <P>loses ground to the default</P>}{" "}
      {/* The gap to the default moves in points (its lead was +8% and is now +173%: +165 pts), not percent. */}
      <b className={tone(v.shift)}>
        {signedTenths(v.shift)} <P>pts</P>
      </b>
    </span>
  );
}

export default function PbeBuilds({ preview }: { preview: BuildPreview | null }) {
  const cases = preview?.site_builds ?? [];
  if (!cases.length) return null;
  const itemOf = items();
  // One row per champion: its own-numbers case first, then each changed augment it takes.
  const champs = new Map<string, SiteCase[]>();
  for (const c of cases) champs.set(c.champion, [...(champs.get(c.champion) ?? []), c]);
  const size = (cs: SiteCase[]) => Math.max(...cs.flatMap((c) => c.builds.map((b) => Math.abs((b.change_counts ? b.change_pct : 0) ?? 0) + Math.abs((b.vs_default?.shift_counts ? b.vs_default.shift : 0) ?? 0))));
  const moving = [...champs.entries()].filter(([, cs]) => cs.some((c) => c.moves)).sort((a, b) => size(b[1]) - size(a[1]));
  const steady = champs.size - moving.length;
  return (
    <section className="card pbe-builds" data-accent="pbe" id="builds">
      <div className="card-head">
        <h2>
          <P>Next patch&apos;s builds</P>
        </h2>
        <span className="card-note">
          <P>projected</P>
        </span>
      </div>
      <p className="muted">
        <P>
          Each champion&apos;s builds, as its page shows them, re-run in the simulator on the test server&apos;s numbers. The number is the default
          build&apos;s change in team fights; the lines say which builds move against each other.
        </P>
      </p>
      {moving.length ? (
        <div className="rank plain recap-movers">
          {moving.map(([alias, cs]) => {
            const own = cs.find((c) => !c.augment) ?? cs[0];
            const d = own.builds[0];
            // The number: the default build's change, from its own numbers or else the first augment case it counts in.
            const lead = [own, ...cs].find((c) => c.builds[0].change_counts)?.builds[0] ?? d;
            const lines = cs.flatMap((c) => c.builds.map((b, i) => <Line key={`${c.augment?.key ?? ""}-${i}`} c={c} b={b} />));
            return (
              <RowLink key={alias} href={`/champions/${alias}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="icon" src={`/icons/champions/${alias}.webp`} alt="" width={24} height={24} loading="lazy" />
                <span className="rank-name">
                  <Name kind="champions" id={alias}>
                    {own.name}
                  </Name>
                  {d.style && (
                    <span className="muted">
                      {" · "}
                      <Style b={d} />
                    </span>
                  )}
                  <span className="pbe-build-items" aria-hidden="true">
                    {d.items.map((id, i) => {
                      const it = itemOf.get(id) ?? itemOf.get(id % 10000);
                      // eslint-disable-next-line @next/next/no-img-element
                      return it?.icon ? <img key={i} src={it.icon} alt="" width={18} height={18} loading="lazy" title={it.name} /> : null;
                    })}
                  </span>
                  {lines}
                </span>
                <span className={`rank-v ${lead.change_counts ? tone(lead.change_pct ?? 0) : "muted"}`}>
                  {lead.change_counts && lead.change_pct !== undefined ? signed(lead.change_pct) : "–"}
                </span>
              </RowLink>
            );
          })}
        </div>
      ) : (
        <p>
          <P>No champion&apos;s builds move by more than 1% on the test server&apos;s numbers.</P>
        </p>
      )}
      {moving.length > 0 && steady > 0 && (
        <p className="sub">
          <P v={{ n: steady }}>{steady === 1 ? "1 more champion is reached by a change, but its builds move by less than 1%." : "{n} more champions are reached by a change, but their builds move by less than 1%."}</P>
        </p>
      )}
    </section>
  );
}
