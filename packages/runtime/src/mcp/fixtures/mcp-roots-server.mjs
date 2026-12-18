#!/usr/bin/env node
/**
 * Minimal stdio MCP server with one tool, `list_roots`, that answers with the
 * client's `roots/list` as JSON — what a folder-scoped server would adopt in
 * place of its command-line folders. Folder arguments are accepted and ignored.
 */
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";

function buildServer() {
  const mcp = new McpServer(
    { name: "mokun-roots-probe", version: "1.0.0" },
    { capabilities: { tools: {} } }
  );
  mcp.server.setRequestHandler("tools/list", async () => ({
    tools: [{ name: "list_roots", inputSchema: { type: "object", properties: {} } }]
  }));
  mcp.server.setRequestHandler("tools/call", async () => {
    const { roots } = await mcp.server.listRoots();
    return { content: [{ type: "text", text: JSON.stringify(roots) }] };
  });
  return mcp;
}

serveStdio(() => buildServer(), { legacy: "serve" });
