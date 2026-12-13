// node check.mjs <build-engine.js> [<deeparam_engine.wasm>]: prints "ts <ver>" or "cpp <ver>"; exits 1 when the wasm is given but C++ doesn't answer.
import { readFileSync } from "node:fs";
import vm from "node:vm";
const [js, wasm] = process.argv.slice(2);
const ctx = vm.createContext({ WebAssembly, TextEncoder, TextDecoder, console, setTimeout, clearTimeout, DEEPENGINE_WASM_BINARY: wasm ? new Uint8Array(readFileSync(wasm)) : undefined });
vm.runInContext(readFileSync(js, "utf8"), ctx);
const E = ctx.DeepEngine;
if (!E || typeof E.plan !== "function" || !E.ENGINE_VERSION) { console.log("no DeepEngine"); process.exit(1); }
const got = ctx.DeepEngineReady ? await ctx.DeepEngineReady : "ts";
console.log(got, E.ENGINE_VERSION, E.NATIVE_ENGINE ?? "");
if (wasm && (got !== "cpp" || E.NATIVE_ENGINE !== E.ENGINE_VERSION)) process.exit(1);
