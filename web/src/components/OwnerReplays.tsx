"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "./I18n";

// The owner's Replays tab on My Stats (Nico 2026-12-13: "include app replays in profile as tab"). It shows existing
// pages, never a rewrite of them:
// - On his PC (in the app, or a browser there while the app runs): the tray's "Replay my games" page, which his app
//   serves on this computer (apps/desktop/src-tauri/src/stats.rs replay_page). It has every game the app recorded, with
//   screenshots and app recordings, plus the older games' report. The tab first asks the app whether it is there (its
//   local address answers only deeparam.com's pages, and only on the owner's PC), then shows the page in a frame.
// - Anywhere else: that older games' report itself (tools/replay in the private PC repo, published as the private
//   replay-history release), passed through by /api/owner/replay/<file> (lib/owner-replay.ts; owner only, nothing
//   stored). It runs in a sandboxed frame with no access to this site, and asks this page for its data files
//   (main.txt, v<n>.txt) by message, one request per file. Screenshots and recordings stay on the PC.
// If neither answers (the feed's token isn't set up yet), it says where the replays live.
export const LOCAL_REPLAY = "http://127.0.0.1:8787/replay/";
const FEED = "/api/owner/replay/";
const PART = /^(main|v\d{1,4})\.txt$/;

// Put in front of the report: its own fetch of main.txt / v<n>.txt becomes a message to this page, answered with the
// file's text (the app's replay window does the same with its saved copy).
const SHIM = `<script>{const F=window.fetch,W=new Map();let n=0;addEventListener("message",(e)=>{const d=e.data;if(e.source!==parent||!d||d.type!=="replay-part")return;const w=W.get(d.id);if(!w)return;W.delete(d.id);if(d.text==null)w[1](new Error(d.name));else w[0](new Response(d.text));});window.fetch=(u,o)=>{const s=String(u);if(!/^(main|v\\d+)\\.txt$/.test(s))return F(u,o);return new Promise((ok,no)=>{const id=++n;W.set(id,[ok,no]);parent.postMessage({type:"replay-part",id,name:s},"*");});};}</script>`;

type State = { kind: "checking" } | { kind: "local" } | { kind: "feed"; doc: string } | { kind: "off" };

/** The report page with the shim first, so it is in place before the page's own script asks for main.txt. */
function withShim(html: string): string {
  return /^\s*<!doctype html>/i.test(html) ? html.replace(/^(\s*<!doctype html>)/i, `$1${SHIM}`) : SHIM + html;
}

async function find(signal: AbortSignal): Promise<State> {
  // A phone or tablet never runs the PC app: go straight to the feed (and don't make its browser ask about this
  // computer's network).
  const local = document.documentElement.dataset.device === "mobile" ? null : await askApp(signal);
  if (local?.ok === true) return { kind: "local" };
  const html = await fetch(`${FEED}app-replay.html`, { cache: "no-store", signal })
    .then((r) => (r.ok ? r.text() : null))
    .catch(() => null);
  return html ? { kind: "feed", doc: withShim(html) } : { kind: "off" };
}

async function askApp(signal: AbortSignal): Promise<{ ok?: boolean } | null> {
  // The app answers at once when it's there; a few seconds without an answer means it isn't.
  const ping = new AbortController();
  const timer = setTimeout(() => ping.abort(), 4000);
  const stop = () => ping.abort();
  signal.addEventListener("abort", stop);
  const local = await fetch(`${LOCAL_REPLAY}ping`, { cache: "no-store", signal: ping.signal })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .finally(() => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    });
  return local;
}

export default function OwnerReplays() {
  const t = useT("stats");
  const [state, setState] = useState<State>({ kind: "checking" });
  const [tries, setTries] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const stop = new AbortController();
    find(stop.signal).then((s) => !stop.signal.aborted && setState(s));
    return () => stop.abort();
  }, [tries]);

  // The report's requests for its data files, answered from the owner-only feed.
  useEffect(() => {
    if (state.kind !== "feed") return;
    const onMessage = (e: MessageEvent) => {
      const win = frame.current?.contentWindow;
      const d = e.data as { type?: string; id?: number; name?: string } | null;
      if (!win || e.source !== win || d?.type !== "replay-part" || typeof d.name !== "string" || !PART.test(d.name)) return;
      const { id, name } = d;
      fetch(FEED + name, { cache: "no-store" })
        .then((r) => (r.ok ? r.text() : null))
        .catch(() => null)
        // The frame is sandboxed (no origin of its own), so the answer can only be addressed to "*".
        .then((text) => win.postMessage({ type: "replay-part", id, name, text }, "*"));
    };
    addEventListener("message", onMessage);
    return () => removeEventListener("message", onMessage);
  }, [state.kind]);

  if (state.kind === "checking") return <p className="acct-hint owner-replays-note">{t("Looking for the DeepARAM app on this computer…")}</p>;
  if (state.kind === "off")
    return (
      <div className="card owner-replays-off">
        <p>{t("Your replays are kept by the DeepARAM app on your PC. Open this tab there, or in a browser on that PC while the app is running.")}</p>
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            setState({ kind: "checking" });
            setTries((n) => n + 1);
          }}
        >
          {t("Look again")}
        </button>
      </div>
    );
  if (state.kind === "feed")
    return (
      <section className="owner-replays" aria-label={t("Replays")}>
        <p className="acct-hint owner-replays-note">
          {t("Your replay report, from your private feed. Screenshots and app recordings stay on your PC: open this tab in the DeepARAM app there to see them.")}
        </p>
        <iframe ref={frame} srcDoc={state.doc} sandbox="allow-scripts" title={t("Replays")} />
      </section>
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
