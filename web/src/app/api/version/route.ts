// GET /api/version: the version of the site that is live now (see DEEPARAM_BUILD in next.config.ts). A page that
// breaks compares it with its own version: a tab left open across an update reloads instead of showing an error.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ build: process.env.DEEPARAM_BUILD ?? "" }, { headers: { "Cache-Control": "no-store" } });
}
