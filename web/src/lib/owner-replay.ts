import "server-only";

// The owner's replay report away from his PC (Nico 2026-12-13, "option A"): the account page's Replays tab normally
// shows the app's own replay page from his PC (components/OwnerReplays.tsx). Elsewhere it shows the older games'
// report that the private PC repo's Replay archive workflow builds (tools/replay, split by split_page.py) and publishes
// as the private `replay-history` release. This passes those files through to the signed-in owner, one request per
// file, streamed: nothing is stored here (no KV, R2, D1 or edge cache). The token is the Worker secret
// REPLAY_GITHUB_TOKEN: a fine-grained token for DeepARAM-PC only, Contents read-only. It is never logged or sent on.

export const REPLAY_TOKEN = "REPLAY_GITHUB_TOKEN";
const RELEASE = "https://api.github.com/repos/nicothomas02/DeepARAM-PC/releases/tags/replay-history";
const ASSET = "https://api.github.com/repos/nicothomas02/DeepARAM-PC/releases/assets/";

/** The report's files (split_page.py): its page, main.txt and v<n>.txt. Nothing else is passed through. */
export function isReplayFile(name: string): boolean {
  return name === "app-replay.html" || name === "main.txt" || /^v(0|[1-9]\d{0,3})\.txt$/.test(name);
}

type Asset = { id: number; name: string };

/** The release asset's id for one of the report's files, from the release's asset list. */
export function assetId(release: unknown, name: string): number | null {
  const assets = (release as { assets?: unknown })?.assets;
  if (!Array.isArray(assets)) return null;
  const hit = (assets as Asset[]).find((a) => a && a.name === name && Number.isSafeInteger(a.id) && a.id > 0);
  return hit ? hit.id : null;
}

export type ReplayFile = { ok: true; body: ReadableStream<Uint8Array> } | { ok: false; status: number; error: string };

/** One report file from the private release, as a stream. `fetcher` is the global fetch (a stand-in in tests). */
export async function replayFile(name: string, token: string | undefined, fetcher: typeof fetch = fetch): Promise<ReplayFile> {
  if (!isReplayFile(name)) return { ok: false, status: 404, error: "Not found." };
  if (!token) return { ok: false, status: 503, error: "not set up" };
  const gh = { Authorization: `Bearer ${token}`, "User-Agent": "DeepARAM-site", "X-GitHub-Api-Version": "2022-11-28" };
  const rel = await fetcher(RELEASE, { headers: { ...gh, Accept: "application/vnd.github+json" } }).catch(() => null);
  if (!rel?.ok) return { ok: false, status: 502, error: "The replay feed didn't answer." };
  const id = assetId(await rel.json().catch(() => null), name);
  if (!id) return { ok: false, status: 404, error: "Not found." };
  // GitHub answers with a short-lived signed link to the file; it is followed without the token.
  let res = await fetcher(ASSET + id, { headers: { ...gh, Accept: "application/octet-stream" }, redirect: "manual" }).catch(() => null);
  const to = res && res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
  if (to && !to.startsWith("https://")) return { ok: false, status: 502, error: "The replay feed didn't answer." };
  if (to) res = await fetcher(to, { headers: { "User-Agent": "DeepARAM-site" } }).catch(() => null);
  if (!res?.ok || !res.body) return { ok: false, status: 502, error: "The replay feed didn't answer." };
  return { ok: true, body: res.body };
}
