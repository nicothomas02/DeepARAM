import { championAliases } from "@/lib/champions";
import { championBuildData } from "@/lib/champion-build";

// One champion's build-engine inputs (lib/champion-build.ts), loaded when a visitor opens the champion page's crit
// picker (components/champion/CritPicker.tsx). Built once per deploy.
export const dynamic = "force-static";
export const dynamicParams = false;

export const generateStaticParams = () => championAliases().map((alias) => ({ alias }));

export async function GET(_: Request, { params }: { params: Promise<{ alias: string }> }) {
  const d = championBuildData((await params).alias);
  return d ? Response.json(d) : new Response("Not found", { status: 404 });
}
