// Writes data/rules.json (the RULES table: source, on, why per rule) and checks ENGINE_VERSION in src/core.cpp, from
// the shipped TypeScript bundle. Run after each TS engine bump: node apps/native/engine/tools/gen-rules.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const ctx = vm.createContext({});
vm.runInContext(readFileSync(join(here, "../../../desktop/ui/engine.js"), "utf8"), ctx);
const E = ctx.DeepEngine;
writeFileSync(join(here, "../data/rules.json"), JSON.stringify(E.RULES, null, 1) + "\n");
const core = readFileSync(join(here, "../src/core.cpp"), "utf8");
const m = core.match(/ENGINE_VERSION = "([^"]+)"/);
console.log(`rules.json: ${Object.keys(E.RULES).length} rules; TS engine ${E.ENGINE_VERSION}, C++ ${m?.[1]}`);
if (m?.[1] !== E.ENGINE_VERSION) { console.error("ENGINE_VERSION differs: port the TS changes, then bump src/core.cpp"); process.exit(1); }
