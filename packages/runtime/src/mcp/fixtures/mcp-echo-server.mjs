#!/usr/bin/env node
/**
 * Minimal stdio MCP server with one tool, `eval_echo`, for the bridge tests.
 * v2 serving entry (`serveStdio`). The Mokun stdio *client* stays on the 2025
 * handshake (`versionNegotiation: legacy`); `legacy: "serve"` keeps this
 * fixture connectable. Do not add it to a stdio `'auto'` allow-list without
 * proving it does not exit on `server/discover`.
 */
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";

const ECHO_TOOL = {
  name: "eval_echo",
  description: "Echo a message back.",
  inputSchema: {
    type: "object",
    properties: {
      message: { type: "string", description: "Text to echo" }
    },
    required: ["message"]
  }
};

function buildServer() {
  const mcp = new McpServer(
    { name: "mokun-eval-echo", version: "1.0.0" },
    { capabilities: { tools: {} } }
  );

  mcp.server.setRequestHandler("tools/list", async () => ({
    tools: [ECHO_TOOL]
  }));

  mcp.server.setRequestHandler("tools/call", async (request) => {
    if (request.params.name !== "eval_echo") {
      return {
        content: [{ type: "text", text: `Unknown tool: ${request.params.name}` }],
        isError: true
      };
    }
    const args = request.params.arguments ?? {};
    const message = typeof args.message === "string" ? args.message : "";
    return {
      content: [{ type: "text", text: `echo:${message}` }]
    };
  });

  return mcp;
}

serveStdio(() => buildServer(), { legacy: "serve" });
