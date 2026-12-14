import { currentAccount } from "@/lib/accounts";
import { serverEnv } from "@/lib/env";
import { REPLAY_TOKEN, replayFile } from "@/lib/owner-replay";

// GET /api/owner/replay/<app-replay.html | main.txt | v<n>.txt>: the owner's replay report from his private feed
// (lib/owner-replay.ts), for the account page's Replays tab when his PC's app isn't reachable. Only the signed-in
// owner gets an answer; anyone else gets 404, as if it weren't here. Streamed, never stored or cached. Everything goes
// out as plain text (the tab puts the page in a sandboxed frame itself), so it never runs as a page on this site.
export const dynamic = "force-dynamic";

const HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Cookie",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "sandbox; default-src 'none'",
};
const json = (obj: unknown, status: number) => Response.json(obj, { status, headers: HEADERS });

export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const a = await currentAccount().catch(() => null);
  if (!a?.owner) return json({ error: "Not found." }, 404);
  const { name } = await params;
  const file = await replayFile(name, serverEnv(REPLAY_TOKEN));
  if (!file.ok) return json({ error: file.error }, file.status);
  return new Response(file.body, { headers: { ...HEADERS, "Content-Type": "text/plain; charset=utf-8" } });
}
