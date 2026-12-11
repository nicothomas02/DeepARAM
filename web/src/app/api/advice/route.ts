import { NextRequest } from "next/server";
import { currentAccount } from "@/lib/accounts";
import { adviceNames, cleanAdviceCard, loadAdvice, MAX_CARD, saveAdvice } from "@/lib/advice-scorecard";
import { ownerAccountFor } from "@/lib/match-history";
import { isPlatform, tokenOwner } from "@/lib/profiles";

// "App vs you" (lib/advice-scorecard.ts), the owner's own scorecard of the app's advice against his picks.
// POST {token, platform, card}: sent by the owner app; the Riot client's token proves it is the owner's Riot account.
// GET: the signed-in owner account's card with the names and icons it needs. Nobody else's, and nothing for others.
const json = (obj: unknown, status = 200) =>
  Response.json(obj, { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });

export async function GET() {
  const a = await currentAccount().catch(() => null);
  if (!a?.owner) return json({ error: "Only for the site owner." }, 401);
  const card = await loadAdvice(a.id).catch(() => null);
  if (!card) return json({ error: "Not yet." }, 404);
  return json({ card, names: adviceNames(card) });
}

export async function POST(req: NextRequest) {
  const text = await req.text();
  if (text.length > MAX_CARD + 10_000) return json({ error: "Too large" }, 413);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: "Bad request" }, 400);
  }
  const { token, platform } = body ?? {};
  if (typeof token !== "string" || !isPlatform(platform)) return json({ error: "Bad request" }, 400);
  const card = cleanAdviceCard(body.card);
  if (!card) return json({ error: "Bad request" }, 400);
  const owner = await tokenOwner(token, platform);
  if (!owner) return json({ error: "Couldn't confirm your account." }, 401);
  const account = await ownerAccountFor(owner.puuid);
  if (!account) return json({ error: "Only for the site owner." }, 403);
  await saveAdvice(account, card);
  return json({ saved: true });
}
