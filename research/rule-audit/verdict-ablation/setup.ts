// Turns off the engine rules named in RULES_OFF (comma-separated) before the test file loads its cases.
import { RULES } from "../../../web/src/lib/engine/build-engine";
for (const r of (process.env.RULES_OFF ?? "").split(",").filter(Boolean)) {
  const rule = (RULES as Record<string, { on: boolean }>)[r];
  if (!rule) throw new Error(`unknown rule ${r}`);
  rule.on = false;
}
