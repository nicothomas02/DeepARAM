// What the public copies of the embeds leave out (scripts/sync-embeds.mjs). Augment win rates stay off the public site
// (Riot's developer policy, src/lib/augment-policy.ts); the signed-in owner gets them from /api/owner/points only.

/** Keys taken out of each augment row of the Chef Specials data, and out of each build (its core's win rate). */
const COOK_AUGMENT_KEYS = ["win_rate", "win_rank"];
const COOK_BUILD_KEYS = ["core_win_rate"];

/**
 * The Chef Specials data file (tools/fun/cook-builds/data.js, `window.COOK_DATA = {...};`) without augment win rates.
 * The page itself never shows them (tools/fun/cook-builds/app.js); the copy in the repo keeps them for its tests.
 * @param {string} text
 * @returns {string}
 */
export function publicCookData(text) {
  const m = /^([\s\S]*?window\.COOK_DATA\s*=\s*)([\s\S]*?)(;?\s*)$/.exec(text);
  if (!m) throw new Error("cook-builds data.js: no window.COOK_DATA");
  const data = JSON.parse(m[2]);
  for (const b of data.builds ?? []) {
    for (const k of COOK_BUILD_KEYS) delete b[k];
    for (const a of b.augments ?? []) for (const k of COOK_AUGMENT_KEYS) delete a[k];
  }
  return `${m[1]}${JSON.stringify(data)}${m[3] || ";\n"}`;
}
