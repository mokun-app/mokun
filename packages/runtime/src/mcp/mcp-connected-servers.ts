// Which servers of a project's MCP stack count as connected, and which of their tools are always offered.
import type { EnabledMcpServer } from "./mcp-runtime.js";
import type { McpToolBridge } from "./mcp-tool-bridge.js";

import { CODEGRAPH_SERVER_ID, isCodegraphServer } from "./codegraph-server-identity.js";

export type BridgedMcpTool = Awaited<ReturnType<McpToolBridge["getTools"]>>[number];

/** Servers whose config actually contributed at least one tool. Config alone
 *  isn't enough — a local HTTP MCP may be down or still starting. */
export function connectedConfiguredMcpServerNames(
  tools: BridgedMcpTool[],
  servers: EnabledMcpServer[]
): string[] {
  const contributingServerIds = new Set(
    tools
      .map((tool) => tool.serverId)
      .filter((serverId): serverId is string => typeof serverId === "string" && serverId.length > 0)
  );
  const configuredNames = new Set(servers.map((server) => server.name));
  const fromConfigured = servers
    .filter(
      (server) =>
        contributingServerIds.has(server.name) ||
        tools.some((tool) => tool.name.startsWith(`mcp_${server.name}_`))
    )
    .map((server) => server.name);
  // Auto-attached servers (code-mode `codegraph-workspace`) are not in mcp.json
  // but still contribute tools once MCP initialize succeeds.
  const autoAttached = [...contributingServerIds].filter((id) => !configuredNames.has(id));
  return [...new Set([...fromConfigured, ...autoAttached])];
}

/** The clients' "2 of 3 connected": of the servers the user configured, not of what Mokun attached itself. */
export function mcpCounters(
  stack: { surface(): { configured: string[]; connected: string[] }; total: number } | undefined
): { mcpConnected: number; mcpTotal: number } {
  if (!stack) return { mcpConnected: 0, mcpTotal: 0 };
  const { configured, connected } = stack.surface();
  const mcpConnected = configured.filter((name) => connected.includes(name)).length;
  return { mcpConnected, mcpTotal: stack.total };
}

/** MCP tools always included in the model's tool inventory regardless of the
 *  usual tool-rerank/pruning pass (CodeGraph + core Playwright browser ops). */
export function defaultPinnedMcpToolNames(
  tools: BridgedMcpTool[],
  servers: EnabledMcpServer[]
): string[] {
  const codegraphIds = new Set([
    CODEGRAPH_SERVER_ID,
    ...servers.filter(isCodegraphServer).map((server) => server.name)
  ]);
  return tools
    .filter((tool) => {
      if (tool.serverId && codegraphIds.has(tool.serverId)) return true;
      const normalized = tool.name.toLowerCase();
      if (!normalized.includes("playwright") && !normalized.includes("browser")) return false;
      return (
        normalized.includes("screenshot") ||
        normalized.includes("console") ||
        normalized.includes("navigate") ||
        normalized.includes("page")
      );
    })
    .map((tool) => tool.name);
}

/** Code mode: the workspace CodeGraph server rides along once it connected. */
export function seedCodegraphAutoAttach(
  ctx: { isChatMode: boolean },
  connected: readonly string[],
  controller: { seedAutoAttachedMcpServers(serverIds: Iterable<string>): void }
): void {
  if (!ctx.isChatMode && connected.includes(CODEGRAPH_SERVER_ID)) {
    controller.seedAutoAttachedMcpServers([CODEGRAPH_SERVER_ID]);
  }
}
