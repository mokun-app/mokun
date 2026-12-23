/**
 * `mokun mcp` — Mokun as an MCP server over stdio (no network listener).
 * One fixed tool list (`mokun-mcp-tools.ts`); every call goes to
 * `MokunMcpBackend`. Results are JSON text; failures are tool errors
 * (`isError`) with a message the calling agent can act on.
 */
import { McpServer } from "@modelcontextprotocol/server";
import {
  serveStdio,
  type ServeStdioOptions,
  type StdioServerHandle
} from "@modelcontextprotocol/server/stdio";

import { unknownErrorMessage } from "../utils/unknown-error.js";
import type { MokunMcpBackend } from "./mokun-mcp-backend.js";
import {
  MOKUN_MCP_PERMISSION_MODES,
  MOKUN_MCP_TOOLS,
  MokunMcpArgumentError,
  boolArg,
  intArg,
  readArgs,
  requiredStringArg,
  stringArg,
  type MokunMcpPermissionMode,
  type MokunMcpToolName
} from "./mokun-mcp-tools.js";

export const MOKUN_MCP_SERVER_NAME = "mokun";

type ToolResult = { content: Array<{ type: "text"; text: string }>; isError?: boolean };

const TOOL_NAMES = new Set<string>(MOKUN_MCP_TOOLS.map((tool) => tool.name));

function permissionModeArg(args: Record<string, unknown>): MokunMcpPermissionMode {
  const raw = stringArg(args, "permissionMode") ?? "ask";
  if (!(MOKUN_MCP_PERMISSION_MODES as readonly string[]).includes(raw)) {
    throw new MokunMcpArgumentError(
      `permissionMode must be ${MOKUN_MCP_PERMISSION_MODES.join(", ")}`
    );
  }
  return raw as MokunMcpPermissionMode;
}

/** Run one tool call against the backend (exported for tests). */
export async function callMokunMcpTool(
  backend: MokunMcpBackend,
  name: MokunMcpToolName,
  rawArgs: unknown,
  signal?: AbortSignal
): Promise<unknown> {
  const args = readArgs(rawArgs);
  switch (name) {
    case "mokun_list_chats": {
      const query = stringArg(args, "query");
      return backend.listChats({
        limit: intArg(args, "limit", { min: 1, max: 100, fallback: 20 }),
        ...(query ? { query } : {})
      });
    }
    case "mokun_read_chat":
      return backend.readChat({
        sessionId: requiredStringArg(args, "sessionId"),
        lastTurns: intArg(args, "lastTurns", { min: 1, max: 100, fallback: 20 }),
        maxChars: intArg(args, "maxChars", { min: 1000, max: 100_000, fallback: 20_000 })
      });
    case "mokun_send_message": {
      const sessionId = stringArg(args, "sessionId");
      const workspace = stringArg(args, "workspace");
      const clientMessageId = stringArg(args, "clientMessageId");
      return backend.sendMessage({
        text: requiredStringArg(args, "text"),
        ...(sessionId ? { sessionId } : {}),
        ...(workspace ? { workspace } : {}),
        ...(clientMessageId ? { clientMessageId } : {}),
        reveal: boolArg(args, "reveal"),
        wait: boolArg(args, "wait"),
        timeoutMs: intArg(args, "timeoutSeconds", { min: 1, max: 600, fallback: 120 }) * 1000
      });
    }
    case "mokun_run_task":
      return backend.runTask({
        prompt: requiredStringArg(args, "prompt"),
        workspace: requiredStringArg(args, "workspace"),
        permissionMode: permissionModeArg(args),
        timeoutMs: intArg(args, "timeoutSeconds", { min: 10, max: 3600, fallback: 600 }) * 1000,
        ...(signal ? { signal } : {})
      });
    case "mokun_search_memory": {
      const workspace = stringArg(args, "workspace");
      return backend.searchMemory({
        query: requiredStringArg(args, "query"),
        ...(workspace ? { workspace } : {}),
        maxResults: intArg(args, "maxResults", { min: 1, max: 50, fallback: 10 })
      });
    }
  }
}

async function toolResult(
  backend: MokunMcpBackend,
  name: string,
  args: unknown,
  signal: AbortSignal
): Promise<ToolResult> {
  if (!TOOL_NAMES.has(name)) {
    return { content: [{ type: "text", text: `Unknown tool: ${name}` }], isError: true };
  }
  try {
    const result = await callMokunMcpTool(backend, name as MokunMcpToolName, args, signal);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (error) {
    const prefix = error instanceof MokunMcpArgumentError ? "Invalid arguments: " : "";
    return {
      content: [{ type: "text", text: `${prefix}${unknownErrorMessage(error)}` }],
      isError: true
    };
  }
}

export function createMokunMcpServer(backend: MokunMcpBackend, version = "1.0.0"): McpServer {
  const mcp = new McpServer(
    { name: MOKUN_MCP_SERVER_NAME, version },
    {
      capabilities: { tools: {} },
      instructions:
        "Mokun is the user's local AI workspace app. Use these tools to read the user's Mokun chats, " +
        "hand work to Mokun (a chat in the running app, or a headless run in a folder) and search " +
        "what Mokun remembers."
    }
  );
  mcp.server.setRequestHandler("tools/list", () =>
    Promise.resolve({
      tools: MOKUN_MCP_TOOLS.map((tool) => ({
        name: tool.name,
        title: tool.annotations.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations
      }))
    })
  );
  mcp.server.setRequestHandler("tools/call", async (request, ctx) =>
    toolResult(backend, request.params.name, request.params.arguments, ctx.mcpReq.signal)
  );
  return mcp;
}

/** Serve on this process's stdin/stdout (or `options.transport`), both MCP eras. */
export function serveMokunMcpStdio(
  backend: MokunMcpBackend,
  options: Omit<ServeStdioOptions, "legacy"> & { version?: string } = {}
): StdioServerHandle {
  const { version, ...serveOptions } = options;
  return serveStdio(() => createMokunMcpServer(backend, version), {
    ...serveOptions,
    legacy: "serve"
  });
}
