// Before `next build` (npm prebuild/predev, with vite-node so the site's own modules load outside Next): writes what the
// MCP server (app/mcp) reads to public/mcp-data/, served as static files. Only public numbers (lib/mcp/data.ts).
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mcpAliases, mcpAugment, mcpChampion, mcpIndex, mcpItem, mcpPbe, mcpSim } from "../src/lib/mcp/data";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "mcp-data");
rmSync(out, { recursive: true, force: true });
const write = (rel: string, data: unknown) => {
  const file = join(out, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data));
};

const index = mcpIndex();
write("index.json", index);
let champs = 0;
for (const alias of mcpAliases()) {
  const c = mcpChampion(alias);
  if (c) (write(`champion/${alias.toLowerCase()}.json`, c), champs++);
}
for (const a of index.augments) write(`augment/${a.slug}.json`, mcpAugment(a.slug));
for (const i of index.items) write(`item/${i.slug}.json`, mcpItem(i.slug));
write("pbe.json", mcpPbe());
const sim = mcpSim();
for (const [alias, row] of Object.entries(sim)) write(`sim/${alias}.json`, row);
console.log(`mcp-data: ${champs} champions, ${index.augments.length} augments, ${index.items.length} items, ${Object.keys(sim).length} sim rows -> public/mcp-data`);
