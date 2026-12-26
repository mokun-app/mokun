import type { ProviderToolCall } from "../provider/openai-compatible-gateway.js";
import type { RankableTool } from "../tools/tool-reranker.js";
import type { ChatClientProfile, ChatToolCatalogGroup } from "../tools/chat-tool-profiles.js";
import { type McpServerCatalogEntry } from "../tools/mcp-tool-policy.js";
import { parseMcpServerId } from "../tools/mcp-tool-names.js";
import type { ToolDescriptor } from "./sub-agent.js";

export const CHAT_SURFACE_SENTINEL = "[MOKUN_CHAT_MODE]";
/** Present when persistent memory is on for the chat; absent where it is off. */
export const CHAT_PROJECT_HISTORY_SENTINEL = "[MOKUN_CHAT_PROJECT_HISTORY]";
/** Present when the chat's project folder holds a project manifest (documents + instructions can be edited); absent in the shared Mokun Chat space. */
export const CHAT_PROJECT_MANIFEST_SENTINEL = "[MOKUN_CHAT_PROJECT_MANIFEST]";

/**
 * Rerank reason of the once-per-submit prepare — the only SPECULATIVE call.
 *
 * Every other reason (`narrated_missing*`, `enable_mcp_server:*`,
 * `tool_failure`, `loop_stall`,
 * `mcp_circuit_open:*`, …) comes from a caller that hit a concrete capability
 * gap and knowingly pays one re-prefill for it. See the monotonic-growth gate.
 */
export const INITIAL_RERANK_REASON = "initial";
/**
 * Compaction paid a prefix re-prefill and pruned unused MCP surface. Re-prepare
 * without speculative adds — otherwise the query that originally loaded a
 * server would put it right back.
 */
export const COMPACTION_SURFACE_PRUNE_REASON = "compaction_prune";

/** Every refresh except the speculative per-submit prepare and the compaction prune asked for a tool. */
export function isDemandDrivenRefresh(rerankReason: string): boolean {
  return rerankReason !== INITIAL_RERANK_REASON && rerankReason !== COMPACTION_SURFACE_PRUNE_REASON;
}

export { ARTIFACT_TOOL_NAMES } from "./artifact-tool-names.js";

export type ControllerTool = ToolDescriptor & { [key: string]: unknown };

export interface ToolDiagnostics {
  profile: "chat" | "code";
  visibleToolNames: string[];
  alwaysOnToolNames: string[];
  mcpToolNames: string[];
  mcpServers: Array<{ name: string; toolCount: number }>;
  mcpConfiguredServerNames: string[];
  mcpConnectedServerNames: string[];
  mcpMissingServerNames: string[];
  codeGraphVisible: boolean;
  codeGraphStatus: "available-lazy" | "not-visible";
  mcpStatus: "connected" | "partial" | "none";
  shellVisible: boolean;
  gitVisible: boolean;
  artifactToolsVisible: boolean;
  rerankedToolCount: number;
  totalToolCount: number;
  lazyMcpEnabled: boolean;
  taskEnabledMcpServerNames: string[];
  mcpServerCatalog: McpServerCatalogEntry[];
  lastToolRerankReason?: string;
  /** Chat only: read-only capability catalog of the offered builtins (GUI hint). */
  chatToolCatalog?: ChatToolCatalogGroup[];
}

export interface PrepareControllerToolsContext {
  query: string;
  rerankReason?: string;
  workspaceSummary: string;
  executeBuiltinTool: (toolCall: ProviderToolCall) => Promise<string>;
  mcpTools?:
    | Array<{
        name: string;
        serverId?: string;
        description?: string;
        parameters?: Record<string, unknown>;
        execute: (args: string) => Promise<string>;
      }>
    | undefined;
  pinnedMcpToolNames?: string[] | undefined;
  clientToolProfile?: ChatClientProfile | undefined;
  taskEnabledMcpServers: Set<string>;
  /** `spawn_subagent` + `subagent_task`. */
  subAgentTools?: readonly ToolDescriptor[] | null | undefined;
  /**
   * The user's browser Developer mode, latched for the session. `false` drops the
   * console / network / evaluate actions from the `browser` schema; absent
   * (eval, tests) keeps the full definition.
   */
  browserDeveloperMode?: boolean | undefined;
  /**
   * Whether the Mokun browser extension is installed in one of the user's browsers,
   * latched for the session: only then does the `browser` schema offer `engine: "chrome"`.
   */
  browserChromeEngine?: boolean | undefined;
  mcpConfiguredServerNames?: string[] | undefined;
  mcpConnectedServerNames?: string[] | undefined;
  mcpDisabledServerNames?: string[] | undefined;
  mcpDisabledToolsByServer?: Record<string, string[]> | undefined;
  resolveMcpUnavailableServers: () => string[];
  /**
   * Tool names already exposed in this session, in the order they were first
   * exposed. Makes the router surface MONOTONIC: see `exposedToolNames`.
   */
  sessionExposedToolNames?: readonly string[] | undefined;
  /**
   * Builtins kept off the wire (`resolveChatDeferredToolNames`,
   * `resolveCodeDeferredToolNames`). They stay in the capability pool; a tool
   * already on this session's wire keeps its place.
   */
  deferredToolNames?: ReadonlySet<string> | undefined;
  /**
   * The deferred names `search_mcp_tools` announces, latched at the session's
   * first prepare (`withDeferredToolNotice`).
   */
  deferredToolNotice?: readonly string[] | undefined;
  /**
   * The project facts latched at the session's first prepare; without it they
   * are read from `workspaceSummary` (eval, tests).
   */
  chatProjectFacts?: ChatProjectFacts | undefined;
}

/** What the chat workspace summary declares about the project the chat belongs to. */
export interface ChatProjectFacts {
  hasHistory: boolean;
  hasManifest: boolean;
}

export interface PrepareToolsResult {
  routerTools: ToolDescriptor[];
  subAgentTools: ToolDescriptor[];
  toolDiagnostics: ToolDiagnostics;
  /**
   * `routerTools` names in serialized order — feed back as
   * `sessionExposedToolNames` on the next call, and clear on session switch.
   */
  exposedToolNames: string[];
}

export function hasExecutableTool(tool: RankableTool): tool is ControllerTool {
  return typeof tool.execute === "function";
}

export function toControllerTool(tool: ToolDescriptor): ControllerTool {
  const next: ControllerTool = { name: tool.name, execute: tool.execute };
  if (tool.description !== undefined) next.description = tool.description;
  if (tool.parameters !== undefined) next.parameters = tool.parameters;
  if ((tool as ControllerTool).serverId !== undefined) {
    next.serverId = (tool as ControllerTool).serverId;
  }
  if (tool.readOnly) next.readOnly = true;
  return next;
}

export function mcpServerNameFromTool(toolName: string): string | null {
  return parseMcpServerId(toolName);
}

export function summarizeMcpServers(
  toolNames: string[]
): Array<{ name: string; toolCount: number }> {
  const counts = new Map<string, number>();
  for (const name of toolNames) {
    const server = mcpServerNameFromTool(name);
    if (!server) continue;
    counts.set(server, (counts.get(server) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, toolCount]) => ({ name, toolCount }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
