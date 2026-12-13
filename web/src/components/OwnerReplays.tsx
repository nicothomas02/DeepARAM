"use client";

import { useEffect, useState } from "react";
import { useT } from "./I18n";

// The owner's Replays tab on My Stats (Nico 2026-12-13: "include app replays in profile as tab"). It is the tray's
// "Replay my games" page, not a copy: the owner's DeepARAM app serves that page and its games on this computer
// (apps/desktop/src-tauri/src/stats.rs replay_page), with every game the app recorded plus the older games' report
// that the private repo's Replay archive workflow builds (tools/replay). Nothing is uploaded to the site for it: the
// tab first asks the app whether it is there (its local address answers only deeparam.com's pages, and only on the
// owner's PC), then shows the page in a frame. Elsewhere (another device, or the app closed) it says where it lives.
export const LOCAL_REPLAY = "http://127.0.0.1:8787/replay/";

type State = "checking" | "on" | "off";

export default function OwnerReplays() {
  const t = useT("stats");
  const [state, setState] = useState<State>("checking");
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let live = true;
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 4000);
    fetch(`${LOCAL_REPLAY}ping`, { cache: "no-store", signal: stop.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => live && setState(j?.ok === true ? "on" : "off"))
      .catch(() => live && setState("off"))
      .finally(() => clearTimeout(timer));
    return () => {
      live = false;
      clearTimeout(timer);
      stop.abort();
    };
  }, [tries]);

  if (state === "checking") return <p className="acct-hint owner-replays-note">{t("Looking for the DeepARAM app on this computer…")}</p>;
  if (state === "off")
    return (
      <div className="card owner-replays-off">
        <p>{t("Your replays are kept by the DeepARAM app on your PC. Open this tab there, or in a browser on that PC while the app is running.")}</p>
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            setState("checking");
            setTries((n) => n + 1);
          }}
        >
          {t("Look again")}
        </button>
      </div>
    );
  return (
    <section className="owner-replays" aria-label={t("Replays")}>
      <iframe src={LOCAL_REPLAY} title={t("Replays")} allow="local-network-access; local-network; loopback-network" />
      <p className="acct-hint">
        <a className="inline-link" href={LOCAL_REPLAY} target="_blank" rel="noopener">
          {t("Open in its own window →")}
        </a>
      </p>
    </section>
  );
}
