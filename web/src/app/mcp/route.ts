import { getNotAllowed, options, PUBLIC_TOOLS, serve } from "@/lib/mcp/server";

// The public MCP server (lib/mcp/server.ts): read-only ARAM Mayhem tools for AI assistants. No sign-in.
export const dynamic = "force-dynamic";

export const POST = (req: Request) => serve(req, PUBLIC_TOOLS);
export const GET = getNotAllowed;
export const OPTIONS = options;
