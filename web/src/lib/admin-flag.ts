// In the browser: whether the site owner is signed in (lib/accounts.ts sets the flag cookie at sign-in, and GET
// /api/account brings it back in step with the server on each visit, lib/account-sync.ts).
// Only decides whether to try loading owner-only files; the server checks the real sign-in.
export const adminFlag = () => typeof document !== "undefined" && /(?:^|;\s*)deeparam-admin-ui=1/.test(document.cookie);

/** Sent when a visit's account check turned the owner flag on or off, so owner-only parts load (or drop) without a reload. */
export const OWNER_EVENT = "deeparam-owner";
