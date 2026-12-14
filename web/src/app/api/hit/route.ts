import { NextRequest } from "next/server";
import { recordHits } from "@/lib/visits";

// POST /api/hit: page views and app download clicks from components/VisitCounter.tsx, one beacon per visit. Only
// daily totals are kept (lib/visits.ts); nothing about the visitor is read or stored. Rate-limited like /api/log.
const MAX_BODY = 4_000;

export async function POST(req: NextRequest) {
  const text = await req.text();
  if (text.length > MAX_BODY) return new Response(null, { status: 413 });
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  await recordHits(data).catch(() => 0);
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
