/**
 * The controller's live MCP state as search and call read it: the enabled tools
 * with their owner and route, connectors and failed servers.
 */

import { createHash } from "node:crypto";

import type { McpConnectorCatalogEntry } from "../mcp/connector-catalog.js";
import { canonicalJson } from "../utils/canonical-json.js";
import { parseMcpServerId } from "./mcp-tool-names.js";
import {
  isMcpToolDisabled,
  resolveMcpServerRoute,
  type McpServerRoute
} from "./mcp-tool-policy.js";

/** A live bridged MCP tool, as the controller holds it (`AgentControllerDeps.mcpTools`). */
export interface McpCapabilityTool {
  name: string;
  serverId?: string;
  description?: string;
  parameters?: Record<string, unknown>;
  readOnly?: boolean;
  execute: (args: string) => Promise<string>;
}

export type McpCapabilityStatus = "ready" | "needs_connection" | "needs_auth" | "unavailable";

/** Everything search and call read — a snapshot of the controller's live MCP state. */
export interface McpCapabilityState {
  tools: readonly McpCapabilityTool[];
  /** Settings-disabled servers — never candidates. */
  disabledServerIds: ReadonlySet<string>;
  /** Settings-disabled raw tool names per server — never candidates. */
  disabledToolsByServer: Map<string, Set<string>>;
  /** Down / circuit-open servers. */
  unavailableServerIds: ReadonlySet<string>;
  /** Servers enabled in MCP settings (configured), connected or not. */
  configuredServerIds: ReadonlySet<string>;
  /** Servers pinned onto the wire (`resolvePinnedMcpServerIds`). */
  pinnedServerIds: ReadonlySet<string>;
  /** Tool names on the wire this request (builtins and bridged MCP tools). */
  wireToolNames: ReadonlySet<string>;
  /** The connector catalog (`MCP_CONNECTOR_CATALOG`). */
  connectors: readonly McpConnectorCatalogEntry[];
  /** Configured servers that broke on their own, with the last connect error (already redacted). */
  failedServers?: ReadonlyArray<{ server: string; error: string }>;
  /** Chat builtins kept off the wire: the default pool and what the user switched off (Settings › Active tools). */
  deferredBuiltins?: readonly McpCapabilityTool[];
}

export interface McpFailedServer {
  server: string;
  status: "unavailable";
  error: string;
}

/**
 * Enabled, configured servers that have no live tools because they failed —
 * the reason a search cannot find them. Servers waiting for the user's
 * sign-in or approval are not failures and never appear here.
 */
export function listFailedMcpServers(state: McpCapabilityState): McpFailedServer[] {
  const live = new Set(listCapabilityTools(state).map((entry) => entry.serverId));
  const seen = new Set<string>();
  const failed: McpFailedServer[] = [];
  for (const { server, error } of state.failedServers ?? []) {
    if (seen.has(server) || live.has(server)) continue;
    if (state.disabledServerIds.has(server) || !state.configuredServerIds.has(server)) continue;
    seen.add(server);
    failed.push({ server, status: "unavailable", error });
  }
  return failed.sort((a, b) => a.server.localeCompare(b.server));
}

export interface McpCapabilityMatch {
  /** `server/tool` for a tool; the connector name for a connector. */
  name: string;
  kind: "tool" | "connector";
  server: string;
  description: string;
  status: McpCapabilityStatus;
  /** Tool matches: how to call it (`native` = its own `mcp_*` schema). */
  route?: McpServerRoute;
  inputSchema?: Record<string, unknown>;
  schemaDigest?: string;
  readOnly?: boolean;
  hint: string;
}

/** Live tool resolved to its owning server and server-native name. */
export interface ResolvedMcpTool {
  tool: McpCapabilityTool;
  serverId: string;
  rawName: string;
  qualifiedName: string;
  route: McpServerRoute;
  /** A deferred builtin: no server, its bare name is the match name. */
  builtin?: true;
}

/** `sha256` of the canonical schema, first 16 hex chars — short enough for a local model to copy. */
export function mcpSchemaDigest(schema: Record<string, unknown> | undefined): string {
  return createHash("sha256")
    .update(canonicalJson(schema ?? {}))
    .digest("hex")
    .slice(0, 16);
}

/**
 * Every enabled live tool with its owner and route. Owner comes from the
 * bridge's `serverId` (server ids may contain `_`), falling back to the name.
 */
export function listCapabilityTools(state: McpCapabilityState): ResolvedMcpTool[] {
  const counts = new Map<string, number>();
  const owned: Array<{ tool: McpCapabilityTool; serverId: string }> = [];
  for (const tool of state.tools) {
    const serverId = tool.serverId ?? parseMcpServerId(tool.name);
    if (!serverId || state.disabledServerIds.has(serverId)) continue;
    if (isMcpToolDisabled(tool, state.disabledToolsByServer)) continue;
    owned.push({ tool, serverId });
    counts.set(serverId, (counts.get(serverId) ?? 0) + 1);
  }
  const mcp = owned.map(({ tool, serverId }): ResolvedMcpTool => {
    const rawName = tool.name.startsWith(`mcp_${serverId}_`)
      ? tool.name.slice(`mcp_${serverId}_`.length)
      : tool.name;
    return {
      tool,
      serverId,
      rawName,
      qualifiedName: `${serverId}/${rawName}`,
      route: resolveMcpServerRoute({
        toolCount: counts.get(serverId) ?? 0,
        pinned: state.pinnedServerIds.has(serverId)
      })
    };
  });
  const builtins = (state.deferredBuiltins ?? []).map((tool): ResolvedMcpTool => ({
    tool,
    serverId: "",
    rawName: tool.name,
    qualifiedName: tool.name,
    route: "call",
    builtin: true
  }));
  return [...mcp, ...builtins];
}

/** Accepts `server/tool` (search output) or the bridged `mcp_<server>_<tool>` name. */
export function findCapabilityTool(
  state: McpCapabilityState,
  requested: string
): ResolvedMcpTool | undefined {
  const name = requested.trim();
  if (!name) return undefined;
  return listCapabilityTools(state).find(
    (entry) => entry.qualifiedName === name || entry.tool.name === name
  );
}

/** Catalog connector named by `linear`, `Linear` or `linear/<tool>` — enabled-or-absent only. */
export function findCapabilityConnector(
  state: McpCapabilityState,
  requested: string
): McpConnectorCatalogEntry | undefined {
  const head = (requested.split("/")[0] ?? "").trim().toLowerCase();
  if (!head) return undefined;
  return state.connectors.find(
    (entry) =>
      !state.disabledServerIds.has(entry.name) &&
      (entry.name.toLowerCase() === head || entry.id.toLowerCase() === head)
  );
}

export function connectorStatus(
  state: McpCapabilityState,
  connector: McpConnectorCatalogEntry,
  tools: readonly ResolvedMcpTool[]
): McpCapabilityStatus {
  if (tools.some((entry) => entry.serverId === connector.name)) {
    return state.unavailableServerIds.has(connector.name) ? "unavailable" : "ready";
  }
  if (!state.configuredServerIds.has(connector.name)) return "needs_connection";
  return state.unavailableServerIds.has(connector.name) ? "unavailable" : "needs_auth";
}
