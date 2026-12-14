import type { Metadata } from "next";
import Link from "@/components/Link";
import Intro from "@/components/Intro";
import DownloadButtons from "@/components/DownloadButtons";
import { pageMeta } from "@/lib/meta";

export const metadata: Metadata = pageMeta(
  "/download",
  "Desktop app",
  "Get the free DeepARAM app for Windows: champ select picks, your build and augment rankings in game, and patch alerts.",
);

const FEATURES = [
  { title: "Champ select", text: "Ranks your champion and the bench for your team.", icon: "M4 5h7v7H4zM13 5h7v7h-7zM4 14h7v5H4zM13 14h7v5h-7z" },
  {
    title: "In game",
    text: "Your next items and augments in ranking order, at the start, while dead and at augment picks.",
    icon: "M3 6h18v11H3zM8 21h8M12 17v4",
  },
  { title: "After the game", text: "A short review of how the game went.", icon: "M5 20V10M12 20V4M19 20v-7" },
  {
    title: "Patch alerts",
    text: "A notice when a new patch or test server build lands, plus the site in its own window.",
    icon: "M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0",
  },
];

// The public desktop app (apps/desktop). Sharing games is opt-in: the app asks once on first launch, off unless the
// player says yes, and the tray item changes it later. Site rule: never name data sources or the backend here.
export default function Download() {
  return (
    <>
      <Intro eyebrow="Desktop app" title="DeepARAM on your computer." art="habackground">
        Free for Windows. Builds and augment picks for ARAM Mayhem, right when you need them.
      </Intro>

      <DownloadButtons />

      <section className="download-grid">
        <article className="card">
          <h2 className="download-h">What it does</h2>
          {/* One icon and one line per feature (round 3 sweep, 2026-12-07: each was a paragraph). */}
          <ul className="download-list download-features">
            {FEATURES.map((f) => (
              <li key={f.title}>
                <svg className="download-icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
                  <path d={f.icon} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>
                  <b>{f.title}</b>
                  <span>{f.text}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="download-note">
            Following Riot&apos;s rules for in-game tools, the app never shows win rates or tells you who&apos;s winning during a game.
          </p>
        </article>

        <article className="card" id="sharing">
          <h2 className="download-h">Share your games, see your trends (optional)</h2>
          <p>
            With sharing on, the review after each game shows your own trends: damage share, damage taken, kill participation, deaths and your most
            played champions over your last 20 games. The first time you open the app, it asks. It&apos;s off unless you say yes, and you can change it
            any time from the tray icon (<b>Share match data</b>).
          </p>
          <div className="download-split">
            <div>
              <b>Shared</b>
              <span>Champions, items, augments, runes, summoner spells, kills, deaths, damage, gold, game length, the result, which of the ten players you were (no name), and the augment cards the app read on your screen.</span>
            </div>
            <div>
              <b>Never shared</b>
              <span>Summoner names, Riot IDs or account ids (yours or anyone&apos;s), or chat.</span>
            </div>
          </div>
          <p className="download-note">
            Your shares are tied together only by a random code made on your computer, never your Riot account. Turning sharing off
            removes the games you sent. Turning it on also sends your recent Mayhem games that the League client still lists (usually about the last 20 games). Shared games go into a pool
            that, once enough players share, will make DeepARAM&apos;s tier lists and builds more accurate; no single game or player is ever shown. Your
            trends are worked out and kept on your computer. More in{" "}
            <Link href="/privacy">Privacy</Link>.
          </p>
        </article>

        <article className="card">
          <details className="download-install">
            <summary className="download-h">Installing</summary>
            <p>
              <b>Windows 10 or 11.</b> Run the installer. The first time, Windows may say &quot;Windows protected your PC&quot;: choose More info, then Run
              anyway. Use Borderless or Windowed mode in League to see the in-game panel.
            </p>
          </details>
        </article>
      </section>
    </>
  );
}
