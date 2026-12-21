import { buildChatToolCatalog } from "../tools/chat-tool-profiles.js";
import { buildMcpServerCatalog, omitDisabledMcpTools } from "../tools/mcp-tool-policy.js";
import { ARTIFACT_TOOL_NAMES } from "./artifact-tool-names.js";
import { resolveAlwaysOnToolNames, type AlwaysOnPins } from "./prepare-tools-pins.js";
import {
  summarizeMcpServers,
  type PrepareControllerToolsContext,
  type ToolDiagnostics
} from "./prepare-tools-shared.js";

type McpDiagnosticsContext = Pick<
  PrepareControllerToolsContext,
  | "mcpTools"
  | "mcpConfiguredServerNames"
  | "mcpConnectedServerNames"
  | "mcpDisabledToolsByServer"
  | "resolveMcpUnavailableServers"
  | "taskEnabledMcpServers"
>;

function resolveMcpStatus(args: {
  configuredMcpServers: string[];
  missingMcpServers: string[];
  mcpToolNames: string[];
  mcpToolCount: number;
}): ToolDiagnostics["mcpStatus"] {
  const { configuredMcpServers, missingMcpServers, mcpToolNames } = args;
  if (configuredMcpServers.length > 0 && missingMcpServers.length === configuredMcpServers.length) {
    return "none";
  }
  if (missingMcpServers.length > 0) return "partial";
  if (mcpToolNames.length === 0) return "none";
  return args.mcpToolCount === mcpToolNames.length ? "connected" : "partial";
}

/** The GUI/trace snapshot of what one prepare offered; reads the surface, never shapes it. */
export function buildToolDiagnostics(
  ctx: McpDiagnosticsContext,
  args: {
    isChatSurface: boolean;
    rerankReason: string;
    visibleToolNames: string[];
    /** Chat builtins kept off the wire that the surface still reaches (search, then `call_mcp_tool`). */
    deferredToolNames: string[];
    alwaysOn: AlwaysOnPins;
    mcpAlwaysOnNames: Set<string>;
    availableCodeNames: Set<string>;
    disabledMcp: Set<string>;
    pinnedMcp: Set<string>;
    lazyMcpEnabled: boolean;
    totalToolCount: number;
  }
): ToolDiagnostics {
  const { mcpTools, taskEnabledMcpServers } = ctx;
  const { isChatSurface, visibleToolNames, disabledMcp } = args;
  const mcpToolNames = visibleToolNames.filter((name) => name.startsWith("mcp_")).sort();
  const configuredMcpServers = [...(ctx.mcpConfiguredServerNames ?? [])].sort();
  const connectedMcpServers = [
    ...(ctx.mcpConnectedServerNames ??
      summarizeMcpServers((mcpTools ?? []).map((tool) => tool.name)).map((server) => server.name))
  ].sort();
  const connectedMcpSet = new Set(connectedMcpServers);
  const circuitUnavailable = ctx
    .resolveMcpUnavailableServers()
    .filter((id) => !disabledMcp.has(id));
  const missingMcpServers = [
    ...new Set([
      ...configuredMcpServers.filter((name) => !connectedMcpSet.has(name)),
      ...circuitUnavailable
    ])
  ].sort();
  const codeGraphVisible = visibleToolNames.some(
    (name) => name.startsWith("codegraph_") || name.includes("_codegraph_")
  );
  return {
    profile: isChatSurface ? "chat" : "code",
    visibleToolNames,
    alwaysOnToolNames: resolveAlwaysOnToolNames(
      args.alwaysOn,
      args.mcpAlwaysOnNames,
      args.availableCodeNames
    ),
    mcpToolNames,
    mcpServers: summarizeMcpServers(mcpToolNames),
    mcpConfiguredServerNames: configuredMcpServers,
    mcpConnectedServerNames: connectedMcpServers,
    mcpMissingServerNames: missingMcpServers,
    codeGraphVisible,
    codeGraphStatus: codeGraphVisible ? "available-lazy" : "not-visible",
    mcpStatus: resolveMcpStatus({
      configuredMcpServers,
      missingMcpServers,
      mcpToolNames,
      mcpToolCount: mcpTools?.length ?? 0
    }),
    shellVisible: visibleToolNames.some((name) => name.startsWith("shell_")),
    gitVisible: visibleToolNames.some((name) => name.startsWith("git_")),
    artifactToolsVisible: visibleToolNames.some((name) => ARTIFACT_TOOL_NAMES.has(name)),
    rerankedToolCount: visibleToolNames.length,
    totalToolCount: args.totalToolCount,
    lazyMcpEnabled: args.lazyMcpEnabled,
    taskEnabledMcpServerNames: [...taskEnabledMcpServers].sort(),
    mcpServerCatalog: buildMcpServerCatalog(
      omitDisabledMcpTools(mcpTools ?? [], ctx.mcpDisabledToolsByServer),
      new Set(mcpToolNames),
      taskEnabledMcpServers,
      { excludeServerIds: disabledMcp, pinnedToolNames: args.pinnedMcp }
    ),
    lastToolRerankReason: args.rerankReason,
    ...(isChatSurface
      ? { chatToolCatalog: buildChatToolCatalog([...visibleToolNames, ...args.deferredToolNames]) }
      : {})
  };
}
