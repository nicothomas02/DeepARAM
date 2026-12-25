"use client";

import { adminFlag, OWNER_EVENT } from "./admin-flag";
import { loadSettings, saveSettings, SETTINGS_EVENT, type Settings } from "./settings";

// Keeps a signed-in visitor's settings the same on every browser. On each visit the saved copy replaces
// this browser's; the first time an account is used here the two are merged (the account's settings over
// this browser's). Changes are sent back a moment after they're made.

export const ACCOUNT_EVENT = "deeparam-account";
const MERGED_KEY = "deeparam-account-merged"; // which account this browser has already merged with
const ICON_KEY = "deeparam-account-icon"; // the account's champion icon, for the header button
export const ICON_EVENT = "deeparam-account-icon";

/** The signed-in account's champion icon (the owner's follows his most played champion), or null. */
export function accountIcon(): string | null {
  if (!signedIn()) return null;
  try {
    return localStorage.getItem(ICON_KEY);
  } catch {
    return null;
  }
}

/** Remembers the account's icon so the header shows it straight away on later pages. */
export function rememberIcon(icon: string | null) {
  try {
    if (localStorage.getItem(ICON_KEY) === icon) return;
    if (icon) localStorage.setItem(ICON_KEY, icon);
    else localStorage.removeItem(ICON_KEY);
  } catch {
    return;
  }
  window.dispatchEvent(new Event(ICON_EVENT));
}

export const signedIn = () => typeof document !== "undefined" && /(?:^|;\s*)deeparam-signed-in=1/.test(document.cookie);

type Saved = { settings: Partial<Settings> };
type Look = { icon?: string | null; owner?: boolean; art?: { icon: string | null } | null };

let applying = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let listening = false;
let ownerSeen: boolean | null = null; // the owner flag after this page's last account check

function push() {
  if (applying || !signedIn()) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    void fetch("/api/account", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ settings: loadSettings() }),
      keepalive: true,
    }).catch(() => {});
  }, 1500);
}

function apply(data: Saved) {
  applying = true;
  try {
    const s = loadSettings();
    if (Object.entries(data.settings).some(([k, v]) => s[k as keyof Settings] !== v)) saveSettings(data.settings);
  } finally {
    applying = false;
  }
}

/** Brings this browser in step with the signed-in account; call after signing in and on each visit. */
export async function syncAccount(): Promise<void> {
  if (!signedIn()) return;
  const wasOwner = adminFlag();
  const res = await fetch("/api/account", { cache: "no-store" }).catch(() => null);
  // The answer sets the owner flag cookie to the server's word (app/api/account/route.ts): if that changed it, the
  // owner-only parts already on the page load (or drop) now (lib/owner-view.ts).
  if (res) {
    const owner = adminFlag();
    // Once per change, even when two checks were in flight at once.
    if (owner !== (ownerSeen ?? wasOwner)) window.dispatchEvent(new Event(OWNER_EVENT));
    ownerSeen = owner;
  }
  const a = res?.ok ? ((await res.json().catch(() => null)) as ({ signedIn: boolean; id: string; data: Saved } & Look) | null) : null;
  if (!a?.signedIn) {
    if (res?.ok) rememberIcon(null);
    window.dispatchEvent(new Event(ACCOUNT_EVENT)); // the session ended; the server cleared the cookies
    return;
  }
  rememberIcon((a.owner && a.art?.icon) || a.icon || null);
  let merged: string | null = null;
  try {
    merged = localStorage.getItem(MERGED_KEY);
  } catch {}
  if (merged !== a.id) {
    apply({ settings: { ...loadSettings(), ...a.data.settings } });
    try {
      localStorage.setItem(MERGED_KEY, a.id);
    } catch {}
    push();
  } else {
    apply(a.data);
  }
  if (!listening) {
    listening = true;
    addEventListener(SETTINGS_EVENT, push);
  }
}

/** After signing out: this browser keeps its copy, but merges again next time an account signs in. */
export function forgetAccount() {
  try {
    localStorage.removeItem(MERGED_KEY);
  } catch {}
  rememberIcon(null);
  window.dispatchEvent(new Event(ACCOUNT_EVENT));
}
