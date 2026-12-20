// ── Agent controller MCP wiring ──────────────────────────────────────────
// MCP-side helpers of `wire-agent-controller.ts`: connected / pinned server
// derivation (used by every project stack, `mcp-stack.ts`) and the global
// add path of the Connectors tile.
import type { McpToolBridge, AgentController } from "@mokun/runtime";

import { CODEGRAPH_SERVER_ID, isCodegraphServer } from "./codegraph-launch.js";
import type { EnabledMcpServer } from "./mcp-runtime.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { writeSealedServerJson } from "./mcp-secret-sealing.js";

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
  ctx: Pick<GuiRuntimeContext, "isChatMode">,
  connected: readonly string[],
  controller: Pick<AgentController, "seedAutoAttachedMcpServers">
): void {
  if (!ctx.isChatMode && connected.includes(CODEGRAPH_SERVER_ID)) {
    controller.seedAutoAttachedMcpServers([CODEGRAPH_SERVER_ID]);
  }
}

/**
 * Write a global mcp.json entry and attach it — the one add path for the
 * Connectors tile (`addMcpServerGlobal`) and model-side connector consent. A
 * global server joins every project's stack, so all live stacks reload and the
 * focused chat's project starts if nothing has.
 * `waitForAttach: false` returns once mcp.json is written so the tile can flip
 * to Connected; a remote OAuth server 401s on initialize, which starts the
 * browser sign-in in the background.
 */
export async function addGlobalMcpServer(
  ctx: Pick<GuiRuntimeContext, "mcpServerManager" | "mcpStacks" | "reportError">,
  json: string,
  waitForAttach = true
): Promise<void> {
  await writeSealedServerJson(json, {}, (sealed) => ctx.mcpServerManager.addGlobalServer(sealed));
  const attach = (): Promise<void> => ctx.mcpStacks.reloadAll(ctx.mcpStacks.focusedRoot());
  if (waitForAttach) {
    await attach();
    return;
  }
  void attach().catch((err: unknown) => ctx.reportError("mcp", err));
}
