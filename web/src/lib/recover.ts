// After a new version of the site goes live, a tab opened before it can ask for script files that
// no longer exist, or mix its old scripts with the new version's pages ("x.b is not a function").
// Reloading picks up the new version; the timestamp stops a reload loop.
const KEY = "deeparam-reloaded";

export const isStaleChunk = (e: Error) => /ChunkLoadError|Loading chunk|Loading CSS chunk|dynamically imported module|Failed to fetch/i.test(`${e.name} ${e.message}`);

/** True when the live site is a different version from the one this tab is running. Unknown counts as false. */
export async function isOldVersion(own = process.env.DEEPARAM_BUILD ?? ""): Promise<boolean> {
  if (!own) return false;
  try {
    const res = await fetch("/api/version", { cache: "no-store" });
    if (!res.ok) return false;
    const { build } = (await res.json()) as { build?: unknown };
    return typeof build === "string" && build !== "" && build !== own;
  } catch {
    return false;
  }
}

export function reloadOnce(): boolean {
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 30_000) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false;
  }
  location.reload();
  return true;
}

/** For an error a page couldn't recover from: reload once if the tab is stale, else hand the error on. */
export async function recoverOrReport(error: Error, report: () => void) {
  if (isStaleChunk(error)) return void reloadOnce();
  if ((await isOldVersion()) && reloadOnce()) return;
  report();
}

export function clearReloadFlag() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {}
}
