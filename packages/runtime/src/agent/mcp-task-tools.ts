/**
 * The MCP-server "task enable" tool plus the mid-run tool refresh it shares. Extracted from AgentController. Like the sendComposer
 * helpers, these functions never import the `AgentController` class — they
 * only see the narrow host bag below (a superset of `SendComposerHost`,
 * since the tool refresh needs the router's last query/mode too).
 */

import {
  groupToolsByMcpServer,
  mcpActivationPoolFromTools,
  parseMcpServerId
} from "../tools/mcp-tool-policy.js";
import {
  connectorStatus,
  findCapabilityConnector,
  listCapabilityTools
} from "../tools/mcp-capability-search.js";
import { buildMcpCapabilityState, connectMcpConnectorForTask } from "./mcp-capability-tools.js";
import { buildToolContextReminder } from "./prompts/system-prompts.js";
import { applyLiveSystemPrompt } from "./send-composer-live-prompt.js";
import { COMPACTION_SURFACE_PRUNE_REASON } from "./prepare-tools-shared.js";
import type { SendComposerHost } from "./send-composer-host.js";

export interface McpTaskToolsHost extends SendComposerHost {
  getLastPrepareQuery(): string;
}

export async function refreshToolsForActiveRun(
  host: McpTaskToolsHost,
  contextQuery: string,
  reason: string
): Promise<boolean> {
  const orchestrator = host.getCurrentOrchestrator() ?? host.getSessionOrchestrator();
  if (!orchestrator) return false;

  const { routerTools, subAgentTools } = await host.prepareTools(
    contextQuery.trim() || host.getLastPrepareQuery(),
    reason
  );
  const epoch = host.getContextEpochController();
  // Compaction sets replacePending=true (onHistoryCompacted → requestEpochReplace).
  // If we defer the replace to the next submit's admitAtBoundary, the baseline
  // changes there → system prompt differs → second KV re-prefill on top of the
  // compaction's own rewrite (measured: 63k + 63k on the Confluence session).
  // Consuming the replace HERE coalesces it with the compaction tool refresh so
  // the system prompt already includes the fresh baseline — one assembly, one
  // re-prefill. admitAtBoundary on the next submit then sees replacePending=false.
  if (reason === COMPACTION_SURFACE_PRUNE_REASON) {
    await epoch.admitAtBoundary(orchestrator.history);
  }
  // The system prompt does not depend on the tool set, so for a tool-only
  // change `updateSystemPrompt` returns false. That does NOT keep the KV warm:
  // Qwen-family templates render the tool block BEFORE the system prompt, so
  // any tool addition still re-prefills the conversation — which is why growth
  // is limited to MCP (`enable_mcp_server`). The changed inventory rides in the
  // request-tail reminder, refreshed here. Skill-body loads use
  // the same apply (`applyLiveSystemPrompt`) on the load turn.
  const promptChanged = applyLiveSystemPrompt(host);
  orchestrator.setToolContextReminder(
    buildToolContextReminder({
      availableToolNames: routerTools.map((tool) => tool.name),
      mcpServerCatalog: host.getToolDiagnostics().mcpServerCatalog,
      mcpUnavailableServerNames: host.resolveMcpUnavailableServers(),
      workspaceRoot: host.deps.workspaceRoot
    })
  );
  const toolsChanged = orchestrator.replaceTools(routerTools, subAgentTools);
  return promptChanged || toolsChanged;
}

export async function enableMcpServerForTask(
  host: McpTaskToolsHost,
  server: string,
  reason?: string
): Promise<string> {
  const normalized = server.trim();
  if (!normalized) {
    return JSON.stringify({ success: false, error: "enable_mcp_server requires server" });
  }
  const pool = mcpActivationPoolFromTools(host.deps.mcpTools, host.deps.mcpDisabledServerNames);
  if (!pool.has(normalized)) {
    // A catalog connector the user has not connected: ask, never connect silently.
    const capabilityState = buildMcpCapabilityState(host);
    const connector = findCapabilityConnector(capabilityState, normalized);
    if (
      connector &&
      connectorStatus(capabilityState, connector, listCapabilityTools(capabilityState)) ===
        "needs_connection"
    ) {
      return connectMcpConnectorForTask(host, connector);
    }
    const connected = [...groupToolsByMcpServer(host.deps.mcpTools ?? []).keys()].sort();
    const unavailable = host.resolveMcpUnavailableServers();
    return JSON.stringify({
      success: false,
      error:
        `MCP server "${normalized}" is not available to enable: it is switched off or not set up on the Connectors page in the sidebar. ` +
        "Only the user can turn it on there: ask them to, or continue without it.",
      availableServers: [...pool].sort(),
      connectedServers: connected,
      ...(unavailable.length > 0
        ? {
            unavailableServers: unavailable,
            hint: "A configured server is listed in unavailableServers when it is down or still waiting for the user's approval (Connectors page). Name it to the user instead of guessing other servers."
          }
        : {})
    });
  }
  // Already task-enabled AND already loaded on the wire → no-op. Calling
  // refreshToolsForActiveRun here would rebuild the tool surface, and the
  // rebuild may reorder schemas (especially after compaction) → full KV
  // re-prefill for zero net capability gain. Measured: 42 Atlassian schemas
  // re-dumped at the FRONT after compaction cost a 4 min re-prefill even
  // though getConfluencePage was already callable and chatMcpServers already
  // listed "atlassian".
  const alreadyEnabled = host.getTaskEnabledMcpServers().has(normalized);
  const alreadyLoaded =
    alreadyEnabled &&
    host
      .getToolDiagnostics()
      .mcpServerCatalog.some((entry) => entry.serverId === normalized && entry.loaded);
  if (alreadyLoaded) {
    const toolCount = (host.deps.mcpTools ?? []).filter(
      (tool) => parseMcpServerId(tool.name) === normalized
    ).length;
    return JSON.stringify({
      success: true,
      server: normalized,
      toolCount,
      refreshed: false,
      message: `MCP server ${normalized} is already loaded with ${toolCount} tool schema(s).`
    });
  }
  // Hybrid route (`resolveMcpServerRoute`): a large server never dumps its
  // schemas onto the wire — the same per-server route search/call read.
  const serverTools = listCapabilityTools(buildMcpCapabilityState(host)).filter(
    (entry) => entry.serverId === normalized
  );
  const toolCount = serverTools.length;
  if (serverTools[0]?.route === "call") {
    return JSON.stringify({
      success: false,
      code: "use_search",
      server: normalized,
      toolCount,
      hint: `${normalized} has ${toolCount} tools — too many to load. Call search_mcp_tools with keywords for the action (e.g. "${normalized} <action>"), then call_mcp_tool.`
    });
  }
  host.getTaskEnabledMcpServers().add(normalized);
  host.getMcpServerHold().hold([normalized]);
  const refreshed = await refreshToolsForActiveRun(
    host,
    `${host.getLastPrepareQuery()}\n${reason ?? `enable MCP server ${normalized}`}`.trim(),
    `enable_mcp_server:${normalized}`
  );
  return JSON.stringify({
    success: true,
    server: normalized,
    toolCount,
    refreshed,
    message: `Loaded ${toolCount} tool schema(s) from MCP server ${normalized}.`
  });
}
