// English names and icons of every augment and finished item, for My Stats' per-champion view (components/AppStats.tsx):
// the saved games only carry ids. Built once per deploy.
import augmentNames from "@/data/augment-names.json";
import { builtItems, item } from "@/lib/items";

export const dynamic = "force-static";

export function GET() {
  const items: Record<number, { name: string; icon: string | null }> = {};
  for (const id of builtItems()) {
    const it = item(id);
    if (it?.name) items[id] = { name: it.name, icon: it.icon ?? null };
  }
  return Response.json({ augments: augmentNames, items });
}
