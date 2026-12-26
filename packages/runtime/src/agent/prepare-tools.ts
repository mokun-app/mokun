import type { ProviderToolDefinition } from "../provider/openai-compatible-gateway.js";
import { BUILTIN_TOOLS } from "../tools/agent-tools.js";
import { withBrowserSurface } from "../tools/definitions/browser-pane-tools.js";
import { withDeferredToolNotice } from "../tools/mcp-deferred-tool-notice.js";
import { resolveChatClientProfile } from "../tools/chat-tool-profiles.js";
import { CHAT_SURFACE_ARTIFACT_TOOL_SET } from "./artifact-tool-names.js";
import {
  CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS,
  CODE_MODE_NON_CODING_EXCLUSIONS
} from "./code-surface-policy.js";
import {
  assembleProfileFilteredTools,
  disabledMcpServerIds,
  enabledMcpTools,
  builtinControllerTools,
  resolveMcpSurfacePolicy
} from "./prepare-tools-assemble.js";
import { buildToolDiagnostics } from "./prepare-tools-diagnostics.js";
import { resolveAlwaysOnPins, resolveTurnPins } from "./prepare-tools-pins.js";
import { selectMonotonicTools } from "./prepare-tools-select.js";
import {
  CHAT_SURFACE_SENTINEL,
  CHAT_PROJECT_HISTORY_SENTINEL,
  CHAT_PROJECT_MANIFEST_SENTINEL,
  INITIAL_RERANK_REASON,
  type ChatProjectFacts,
  type PrepareControllerToolsContext,
  type PrepareToolsResult
} from "./prepare-tools-shared.js";

export {
  CHAT_SURFACE_SENTINEL,
  INITIAL_RERANK_REASON,
  COMPACTION_SURFACE_PRUNE_REASON,
  summarizeMcpServers
} from "./prepare-tools-shared.js";
export type {
  ChatProjectFacts,
  ToolDiagnostics,
  PrepareControllerToolsContext,
  PrepareToolsResult
} from "./prepare-tools-shared.js";
export { ARTIFACT_TOOL_NAMES } from "./artifact-tool-names.js";
export { CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS } from "./code-surface-policy.js";

/** What a chat must have for each project tool: memory for the chat readers, a project manifest for documents and instructions. */
const CHAT_PROJECT_TOOL_FACT: Readonly<Record<string, keyof ChatProjectFacts>> = {
  list_project_chats: "hasHistory",
  read_project_chat: "hasHistory",
  list_project_documents: "hasManifest",
  save_project_document: "hasManifest",
  update_project_instructions: "hasManifest"
};

/** The chat builtins, minus the project tools whose backing fact (memory, manifest) the chat lacks. */
export function selectChatModeBuiltinTools<T extends { function: { name: string } }>(
  tools: readonly T[],
  project: ChatProjectFacts
): T[] {
  return tools.filter((t) => {
    const needs = CHAT_PROJECT_TOOL_FACT[t.function.name];
    return needs === undefined || project[needs];
  });
}

/**
 * The code-mode builtin capability pool: every builtin minus chat-project-only
 * tools, chat artifact/Office renderers and the legacy frontdoors. One owner —
 * the GUI surface and the live eval read the same pool.
 */
export function selectCodeModeBuiltinTools<T extends { function: { name: string } }>(
  builtins: readonly T[]
): T[] {
  return builtins.filter(
    (t) =>
      !CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS.has(t.function.name) &&
      !CODE_MODE_NON_CODING_EXCLUSIONS.has(t.function.name) &&
      !CHAT_PROJECT_ONLY_TOOLS.has(t.function.name) &&
      !CHAT_SURFACE_ARTIFACT_TOOL_SET.has(t.function.name)
  );
}

/**
 * Chat-project builtins. Combined with
 * `CHAT_SURFACE_ARTIFACT_TOOL_SET` this is the exclusion owner for the code
 * capability pool — tests must derive expected names from these sets, not a
 * second hardcoded 75-name list.
 */
export const CHAT_PROJECT_ONLY_TOOLS: ReadonlySet<string> = new Set(
  Object.keys(CHAT_PROJECT_TOOL_FACT)
);

/**
 * Builtins that act only on connected MCP tools: `enable_mcp_server` routes to a
 * deferred integration, and `run_mcp_script` chains MCP calls (Mokun's own
 * builtins stay outside its program). Without MCP tools they have nothing to
 * do. Once a session has offered one it stays: a flapping server must not drop
 * and re-append it, each of which re-prefills.
 */
const MCP_DEPENDENT_BUILTINS: ReadonlySet<string> = new Set([
  "enable_mcp_server",
  "run_mcp_script"
]);

function withoutIdleMcpBuiltins<T extends { function: { name: string } }>(
  tools: readonly T[],
  ctx: Pick<
    PrepareControllerToolsContext,
    "mcpTools" | "mcpDisabledServerNames" | "sessionExposedToolNames"
  >
): T[] {
  const hasMcp = enabledMcpTools(ctx.mcpTools, disabledMcpServerIds(ctx)).length > 0;
  return tools.filter(
    (t) =>
      !MCP_DEPENDENT_BUILTINS.has(t.function.name) ||
      hasMcp ||
      ctx.sessionExposedToolNames?.includes(t.function.name)
  );
}

/** The surface's builtins: the chat builtins or the code capability pool; no per-query filtering. */
function selectSurfaceBuiltinTools(
  ctx: Pick<
    PrepareControllerToolsContext,
    | "browserDeveloperMode"
    | "browserChromeEngine"
    | "deferredToolNotice"
    | "mcpTools"
    | "mcpDisabledServerNames"
    | "sessionExposedToolNames"
  >,
  isChatSurface: boolean,
  project: ChatProjectFacts
): ProviderToolDefinition[] {
  const surfaceToolsForMode = withoutIdleMcpBuiltins(
    withDeferredToolNotice(
      isChatSurface
        ? selectChatModeBuiltinTools(BUILTIN_TOOLS, project)
        : selectCodeModeBuiltinTools(BUILTIN_TOOLS),
      ctx.deferredToolNotice,
      isChatSurface
    ),
    ctx
  );
  return withBrowserSurface(surfaceToolsForMode, {
    developerMode: ctx.browserDeveloperMode,
    chromeEngine: ctx.browserChromeEngine
  });
}

/** Reads the project facts a chat workspace summary declares; a session latches the first reading. */
export function readChatProjectFacts(workspaceSummary: string): ChatProjectFacts {
  return {
    hasHistory: workspaceSummary.includes(CHAT_PROJECT_HISTORY_SENTINEL),
    hasManifest: workspaceSummary.includes(CHAT_PROJECT_MANIFEST_SENTINEL)
  };
}

function prepareToolsResult(
  executableRouterTools: PrepareToolsResult["routerTools"],
  routerVisibleTools: PrepareToolsResult["subAgentTools"],
  mcpAlwaysOnNames: ReadonlySet<string>,
  toolDiagnostics: PrepareToolsResult["toolDiagnostics"]
): PrepareToolsResult {
  // Sub-agents get all tools — role-based filtering and goal-based reranking
  // happens in sub-agent-executor.ts (which has the actual agentType and goal).
  // No pre-ranking here to avoid double-reranking and unintended tool drops.
  return {
    routerTools: executableRouterTools,
    exposedToolNames: executableRouterTools.map((tool) => tool.name),
    // MCP the user pinned or the session loaded stays on a sub-agent's wire
    // whatever its goal (host declaration — never a server-name guess).
    subAgentTools: routerVisibleTools.map((tool) =>
      mcpAlwaysOnNames.has(tool.name) ? { ...tool, pinned: true } : tool
    ),
    toolDiagnostics
  };
}

export function prepareControllerTools(ctx: PrepareControllerToolsContext): PrepareToolsResult {
  const { query, rerankReason = INITIAL_RERANK_REASON, workspaceSummary, mcpTools } = ctx;

  const isChatSurface = workspaceSummary.includes(CHAT_SURFACE_SENTINEL);
  const project = ctx.chatProjectFacts ?? readChatProjectFacts(workspaceSummary);

  const surfaceBuiltinTools = selectSurfaceBuiltinTools(ctx, isChatSurface, project);

  // A session passes its latched profile; direct callers (eval, tests) get the
  // one their workspace summary declares.
  const profile = ctx.clientToolProfile ?? resolveChatClientProfile(workspaceSummary);

  // They follow the fixed builtin block, so its bytes never change.
  const offeredSubAgentTools = ctx.subAgentTools ?? [];

  const profileFilteredTools = assembleProfileFilteredTools({
    builtinTools: builtinControllerTools(surfaceBuiltinTools, ctx.executeBuiltinTool),
    offeredSubAgentTools,
    mcpTools,
    profile
  });

  const { disabledMcp, pinnedMcp, mcpAlwaysOnNames, lazyMcpEnabled, lazyFilteredTools } =
    resolveMcpSurfacePolicy(ctx, profileFilteredTools);
  const routerVisibleTools = lazyFilteredTools;

  const availableCodeNames = new Set(routerVisibleTools.map((tool) => tool.name));
  const alwaysOn = resolveAlwaysOnPins({
    isChatSurface,
    profile,
    mcpTools,
    routerVisibleTools,
    mcpAlwaysOnNames,
    availableCodeNames,
    deferredToolNames: ctx.deferredToolNames
  });
  const turnPins = resolveTurnPins({
    isChatSurface,
    rerankReason,
    query,
    alwaysOn,
    mcpAlwaysOnNames,
    offeredSubAgentToolNames: offeredSubAgentTools.map((tool) => tool.name),
    routerVisibleTools
  });

  const executableRouterTools = selectMonotonicTools({
    ...turnPins,
    routerVisibleTools,
    isChatSurface,
    rerankReason,
    sessionExposedToolNames: ctx.sessionExposedToolNames,
    deferredToolNames: ctx.deferredToolNames
  });
  const visibleToolNames = executableRouterTools.map((t) => t.name);
  const toolDiagnostics = buildToolDiagnostics(ctx, {
    isChatSurface,
    rerankReason,
    visibleToolNames,
    deferredToolNames: [...(ctx.deferredToolNames ?? [])].filter((name) =>
      availableCodeNames.has(name)
    ),
    alwaysOn,
    mcpAlwaysOnNames,
    availableCodeNames,
    disabledMcp,
    pinnedMcp,
    lazyMcpEnabled,
    totalToolCount: routerVisibleTools.length
  });

  return prepareToolsResult(
    executableRouterTools,
    routerVisibleTools,
    mcpAlwaysOnNames,
    toolDiagnostics
  );
}
