"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { MAX_HITS, optedOut, refKind, routeOf, type Hit, type Ref } from "@/lib/funnel";
import { OWNER_FLAG } from "@/lib/account-cookies";

// Counts page views and app download clicks for the owner's funnel (lib/funnel.ts, owner page /account/edit). The
// views of a visit are held in memory and sent together in one beacon when the tab is hidden or closed, so a visit
// costs one request however many pages it opens; a download click is sent at once. Nothing is sent with Do Not Track
// or Global Privacy Control on, for the owner's own visits, or for automated browsers. No cookie or storage is used.

const queue: Hit[] = [];
let entry: Ref | null = null; // where this visit came from, set on its first page
let from = "/download"; // the last page before the download page

function silent(): boolean {
  try {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean; webdriver?: boolean };
    if (nav.webdriver || optedOut(nav, window as unknown as { doNotTrack?: string | null })) return true;
    return document.cookie.split("; ").some((c) => c.startsWith(`${OWNER_FLAG}=`));
  } catch {
    return true;
  }
}

function flush() {
  if (!queue.length) return;
  const body = JSON.stringify({ e: queue.splice(0, MAX_HITS) });
  try {
    if (!navigator.sendBeacon?.("/api/hit", new Blob([body], { type: "application/json" }))) {
      fetch("/api/hit", { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => {});
    }
  } catch {
    // Counting must never break the page.
  }
}

function add(hit: Hit) {
  queue.push(hit);
  if (queue.length >= MAX_HITS) flush();
}

export default function VisitCounter() {
  const path = usePathname();

  useEffect(() => {
    if (silent()) return;
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a) return;
      let url: URL;
      try {
        url = new URL(a.href, location.href);
      } catch {
        return;
      }
      if (url.origin !== location.origin || !url.pathname.startsWith("/download/")) return;
      add(["download", from, entry ?? "direct"]);
      flush();
    };
    document.addEventListener("visibilitychange", onHide);
    addEventListener("pagehide", flush);
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      removeEventListener("pagehide", flush);
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  useEffect(() => {
    if (silent()) return;
    const route = routeOf(path);
    const ref: Ref = entry === null ? refKind(document.referrer, location.hostname) : "site";
    entry ??= ref;
    add(["view", route, ref]);
    if (route !== "/download") from = route;
  }, [path]);

  return null;
}
