#!/usr/bin/env node
/**
 * stdio MCP server that speaks only the 2026-07-28 revision: a 2025
 * `initialize` is answered with the unsupported-protocol-version error. One
 * tool `echo` that returns its `text` argument.
 */
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";

function buildServer() {
  const mcp = new McpServer(
    { name: "mokun-modern-only-fixture", version: "1.0.0" },
    { capabilities: { tools: {} } }
  );

  mcp.server.setRequestHandler("tools/list", async () => ({
    tools: [
      {
        name: "echo",
        description: "Returns its text argument.",
        inputSchema: { type: "object", properties: { text: { type: "string" } } }
      }
    ]
  }));

  mcp.server.setRequestHandler("tools/call", async (request) => ({
    content: [{ type: "text", text: String(request.params.arguments?.text ?? "") }]
  }));

  return mcp;
}

serveStdio(() => buildServer(), { legacy: "reject" });
