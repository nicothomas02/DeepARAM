import type { NextConfig } from "next";
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// The live patch, read at build time. The Worker has no repo files, so routes that run per request
// (like /api/games) fall back to this; see livePatch() in src/lib/highlights.ts.
const PATCHES = join(process.cwd(), "..", "data", "cn", "history", "patches.csv");
const LIVE_PATCH = existsSync(PATCHES)
  ? (readFileSync(PATCHES, "utf8").trim().split(/\r?\n/).at(-1)?.split(",")[0] ?? "")
  : "";

// Which version of the site this is: the deployed commit (Cloudflare's build sets WORKERS_CI_COMMIT_SHA), else the
// local git commit. The error page compares it with /api/version to spot a tab still running an older version.
const gitHead = () => {
  try {
    return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
};
const BUILD = (process.env.WORKERS_CI_COMMIT_SHA || process.env.GITHUB_SHA || gitHead()).slice(0, 12);

// Sent with every page. The site frames its own /embed pages, so framing is limited to itself.
// The content policy only reports for now (inline theme scripts, embeds); enforce it once it's quiet.
const CSP = [
  "default-src 'self'",
  // challenges.cloudflare.com: the bot check on the Simulator leaderboard and account sign-in (lib/bot-check.ts), script and frame.
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://static.cloudflareinsights.com https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: data:",
  "font-src 'self' data:",
  // 127.0.0.1:8787: My Stats importing through Mayhem Stats on the player's own computer (dashboard/app.js).
  "connect-src 'self' https://cloudflareinsights.com http://127.0.0.1:8787",
  // 127.0.0.1:8787/replay/: the owner's Replays tab on My Stats framing his app's replay page (components/OwnerReplays.tsx).
  "frame-src 'self' https://challenges.cloudflare.com http://127.0.0.1:8787",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");
const SECURITY_HEADERS = [
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Content-Security-Policy-Report-Only", value: CSP },
];

// Cross-origin isolation for the Simulator only (2026-12-07): with it the browser allows shared memory, and the
// fight engine runs on every core (simulator/viewer/sim-worker.js picks mayhem_sim_mt.js). The page that frames it
// (/simulator) and the framed pages, workers and engine files (/embed/simulator/*) all need it; every other page
// stays as it is. Everything these pages load is from this site, or sends CORS or CORP headers (Cloudflare's
// analytics script and bot check). public/_headers sends the same for the static files on Cloudflare.
const ISOLATED = [
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
];

const nextConfig: NextConfig = {
  env: { DEEPARAM_LIVE_PATCH: /^\d+\.\d+$/.test(LIVE_PATCH) ? LIVE_PATCH : "", DEEPARAM_BUILD: BUILD },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      { source: "/simulator", headers: ISOLATED },
      { source: "/embed/simulator/:path*", headers: ISOLATED },
      // The desktop app's companion window (apps/desktop/ui/companion.html) reads these public files from its own origin.
      {
        source: "/data/:file(team-fit.json|duos.json|augment-picks.json|overlay.json|damage-types.json|mechanism-profiles.json|why-best.json|previews.json|kit-interactions.json|role-scores.json)",
        headers: [{ key: "Access-Control-Allow-Origin", value: "*" }],
      },
      // The shared build engine, for apps that fetch it rather than load it with a script tag.
      { source: "/engine/build-engine.js", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] },
      // Its C++ engine (WebAssembly), which the engine loads next to itself.
      { source: "/engine/cpp/:file*", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] },
    ];
  },
  // OAuth metadata for the owner's MCP server (app/mcp/owner, lib/mcp/oauth.ts) at the addresses the specs fix.
  async rewrites() {
    return [
      { source: "/.well-known/oauth-authorization-server", destination: "/api/mcp/oauth/metadata" },
      { source: "/.well-known/oauth-authorization-server/:path*", destination: "/api/mcp/oauth/metadata" },
      { source: "/.well-known/openid-configuration", destination: "/api/mcp/oauth/metadata" },
      { source: "/.well-known/oauth-protected-resource", destination: "/api/mcp/oauth/resource" },
      { source: "/.well-known/oauth-protected-resource/:path*", destination: "/api/mcp/oauth/resource" },
    ];
  },
  // Old addresses of moved tabs. A #hash (like /tools/champions#Yasuo) carries over.
  async redirects() {
    return [
      ["/china", "/tier-list"],
      ["/tools", "/"],
      ["/tools/simulator", "/simulator"],
      ["/tools/lab", "/kitchen"],
      ["/lab", "/kitchen"],
      ["/tools/champions", "/champions"],
      ["/tools/guide", "/info"],
      ["/guide", "/info"],
      ["/tools/fun", "/kitchen"],
      ["/tools/cook-builds", "/kitchen"],
      ["/tools/kitchen", "/kitchen"],
      // The Status page was removed.
      ["/status", "/"],
      // The owner's tools moved under the account page when accounts replaced the editor password.
      ["/admin", "/account/edit"],
      ["/admin/simulator", "/simulator"],
      // The 3D Simulator opens from the owner-only switch on /simulator now.
      ["/account/simulator", "/simulator"],
      // My Stats moved onto the account page, then to the desktop apps (2026-11-24).
      ["/stats", "/account"],
      // Research is the Methodology page's Research tab (one page since 2026-11-24, its own tab since 2026-11-27);
      // Region Teams was removed (Nico, 2026-11-24: cut bloat).
      ["/research", "/methodology?tab=research"],
      ["/info/region-teams", "/info"],
    ]
      .map(([source, destination]) => ({ source, destination, permanent: true }))
      .concat([
        // What to build for a champion is on its page now; with no champion, the tier list.
        ...["/what-to-build", "/builds"].flatMap((source) => [
          { source, has: [{ type: "query" as const, key: "champ", value: "(?<champ>[A-Za-z]+)" }], missing: [{ type: "query" as const, key: "tab" }], destination: "/champions/:champ", permanent: true },
          { source, has: [{ type: "query" as const, key: "tab", value: "helper" }, { type: "query" as const, key: "champ", value: "(?<champ>[A-Za-z]+)" }], destination: "/champions/:champ", permanent: true },
        ]),
        { source: "/builds", has: [{ type: "query" as const, key: "tab", value: "helper" }], destination: "/tier-list", permanent: true },
        { source: "/what-to-build", destination: "/tier-list", permanent: true },
        // Compare was removed; its addresses open the Tier List.
        { source: "/compare", destination: "/tier-list", permanent: true },
        { source: "/builds", has: [{ type: "query" as const, key: "tab", value: "compare" }], destination: "/tier-list", permanent: true },
        // The augment tier list is a Tier List tab now.
        ...["tab", "rarity", "style"].map((key) => ({
          source: "/augments",
          has: [{ type: "query" as const, key, value: key === "tab" ? "tiers" : undefined }],
          destination: "/tier-list?tab=augments",
          permanent: true,
        })),
        // Duos sit under the Tier List's Champions tab now (?cview=duos); tab=champions overrides the old tab=duos.
        ...["/augments", "/tier-list"].map((source) => ({
          source,
          has: [{ type: "query" as const, key: "tab", value: "duos" }],
          destination: "/tier-list?tab=champions&cview=duos",
          permanent: true,
        })),
        // Other Augments page tabs carry over to the Tier List.
        { source: "/augments", has: [{ type: "query" as const, key: "tab", value: "(?<tab>.+)" }], destination: "/tier-list?tab=:tab", permanent: true },
        { source: "/augments", destination: "/tier-list?tab=augments", permanent: true },
        // Items is a Tier List tab now; its filters carry over under their own names. Item pages stay at /items/<slug>.
        { source: "/items", has: [{ type: "query" as const, key: "tag", value: "(?<tag>.+)" }], destination: "/tier-list?tab=items&itag=:tag", permanent: true },
        { source: "/items", destination: "/tier-list?tab=items", permanent: true },
        // The build tools (Build Editor, Team Builder) were removed; their addresses open the Tier List.
        ...["/builds", "/builder", "/synergy"].map((source) => ({ source, destination: "/tier-list", permanent: true })),
        // The Simulator's Tuning and Accuracy tabs are Methodology > Research studies now (Nico, 2026-12-07).
        ...[
          ["tuning", "simulator-tuning"],
          ["accuracy", "simulator-accuracy"],
        ].map(([tab, study]) => ({
          source: "/simulator",
          has: [{ type: "query" as const, key: "tab", value: tab }],
          destination: `/methodology?tab=research#${study}`,
          permanent: true,
        })),
        // The leaderboards are the Simulator's Leaderboards tab again (Nico 2026-12-11); the page's stat tab moves from
        // ?tab= to ?stat=, and its other keys (builds, sort, q) carry over as they are.
        {
          source: "/simulator/leaderboards",
          has: [{ type: "query" as const, key: "tab", value: "(?<stat>.+)" }],
          destination: "/simulator?tab=leaderboards&stat=:stat",
          permanent: true,
        },
        { source: "/simulator/leaderboards", destination: "/simulator?tab=leaderboards", permanent: true },
        // Infinite Ryze is a Calculators tab now (it was a Kitchen tab, and a Simulator tab before that).
        { source: "/simulator/infinite-ryze", destination: "/calculators?tab=infinite-ryze", permanent: true },
        ...["/simulator", "/kitchen"].map((source) => ({
          source,
          has: [{ type: "query" as const, key: "tab", value: "infinite-ryze" }],
          destination: "/calculators?tab=infinite-ryze",
          permanent: true,
        })),
        // Short addresses for each calculator.
        ...["ryze", "ashe"].map((c) => ({ source: `/calculators/infinite-${c}`, destination: `/calculators?tab=infinite-${c}`, permanent: false })),
        // Augments by icon and Draft practice were removed; their tabs open the augment tier list.
        { source: "/tier-list", has: [{ type: "query" as const, key: "tab", value: "groups|draft" }], destination: "/tier-list?tab=augments", permanent: true },
        { source: "/draft", destination: "/tier-list?tab=augments", permanent: false },
        // Pages that once existed for another mode's stand-ins of a champion.
        { source: "/champions/Jade_:alias", destination: "/champions/:alias", permanent: true },
        // Common guesses for the sign-in page; accounts live at /account.
        ...["/signin", "/sign-in", "/login", "/log-in", "/signup", "/sign-up", "/register"].map((source) => ({ source, destination: "/account", permanent: false })),
        // Patch pages moved from client version numbers (16.20) to Riot's patch numbers (26.20).
        ...[15, 16, 17, 18, 19].map((v) => ({ source: `/patches/${v}.:minor(\\d{1,2})`, destination: `/patches/${v + 10}.:minor`, permanent: true })),
      ]);
  },
};

export default nextConfig;

// Lets `next dev` read Cloudflare bindings and .dev.vars.
import("@opennextjs/cloudflare").then((m) => m.initOpenNextCloudflareForDev());
