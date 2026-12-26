import type { ProviderToolDefinition } from "../provider/openai-compatible-gateway.js";
import {
  isToolAllowedForClientProfile,
  type ChatClientProfile
} from "../tools/chat-tool-profiles.js";
import { filterToolsForLazyMcpLoad } from "../tools/mcp-tool-policy.js";
import { parseMcpServerId } from "../tools/mcp-tool-names.js";
import type { ToolDescriptor } from "./sub-agent.js";
import {
  toControllerTool,
  type ControllerTool,
  type PrepareControllerToolsContext
} from "./prepare-tools-shared.js";

/** The surface's builtins as executable controller tools. */
export function builtinControllerTools(
  builtins: readonly ProviderToolDefinition[],
  executeBuiltinTool: PrepareControllerToolsContext["executeBuiltinTool"]
): ControllerTool[] {
  return builtins.map((t): ControllerTool => {
    const tool: ControllerTool = {
      name: t.function.name,
      execute: (args: string) =>
        executeBuiltinTool({
          id: `call_${Date.now()}`,
          type: "function",
          function: { name: t.function.name, arguments: args }
        })
    };
    if (t.function.description !== undefined) tool.description = t.function.description;
    if (t.function.parameters !== undefined) tool.parameters = t.function.parameters;
    return tool;
  });
}

/**
 * Builtins, sub-agent tools and MCP tools behind a hard allowlist: a benchmark
 * override or a future assembly change can never surface — or execute — a tool
 * the profile forbids.
 */
export function assembleProfileFilteredTools(args: {
  builtinTools: ControllerTool[];
  offeredSubAgentTools: readonly ToolDescriptor[];
  mcpTools: PrepareControllerToolsContext["mcpTools"];
  profile: ChatClientProfile;
}): ControllerTool[] {
  const allTools: ControllerTool[] = [...args.builtinTools];
  allTools.push(...args.offeredSubAgentTools.map(toControllerTool));
  if (args.mcpTools) allTools.push(...args.mcpTools.map(toControllerTool));
  return allTools.filter(
    (tool) =>
      parseMcpServerId(tool.name) !== null || isToolAllowedForClientProfile(args.profile, tool.name)
  );
}

export interface McpSurfacePolicy {
  disabledMcp: Set<string>;
  pinnedMcp: Set<string>;
  /** Task-enabled / sticky MCP plus standing pins: whole set on the wire at once. */
  mcpAlwaysOnNames: Set<string>;
  lazyMcpEnabled: boolean;
  lazyFilteredTools: ControllerTool[];
}

/** Server ids the project switched off. */
export function disabledMcpServerIds(
  ctx: Pick<PrepareControllerToolsContext, "mcpDisabledServerNames">
): Set<string> {
  return new Set([...(ctx.mcpDisabledServerNames ?? [])].map((id) => id.trim()).filter(Boolean));
}

/** The MCP tools left once the project's disabled servers are removed. */
export function enabledMcpTools<T extends { name: string }>(
  mcpTools: readonly T[] | undefined,
  disabled: ReadonlySet<string>
): T[] {
  return (mcpTools ?? []).filter((tool) => {
    const serverId = parseMcpServerId(tool.name);
    return !serverId || !disabled.has(serverId);
  });
}

/** Which MCP tools stay, are pinned, or are deferred behind `enable_mcp_server`. */
export function resolveMcpSurfacePolicy(
  ctx: Pick<
    PrepareControllerToolsContext,
    | "mcpTools"
    | "pinnedMcpToolNames"
    | "taskEnabledMcpServers"
    | "mcpDisabledServerNames"
    | "mcpDisabledToolsByServer"
  >,
  profileFilteredTools: ControllerTool[]
): McpSurfacePolicy {
  const { mcpTools, taskEnabledMcpServers } = ctx;
  const disabledMcp = disabledMcpServerIds(ctx);
  const pinnedMcp = new Set(
    (ctx.pinnedMcpToolNames ?? []).filter((name) => {
      const serverId = parseMcpServerId(name);
      return !serverId || !disabledMcp.has(serverId);
    })
  );
  const taskEnabledMcpToolNames = new Set(
    (mcpTools ?? [])
      .map((tool) => tool.name)
      .filter((name) => {
        const serverId = parseMcpServerId(name);
        return (
          serverId !== null && taskEnabledMcpServers.has(serverId) && !disabledMcp.has(serverId)
        );
      })
  );
  const mcpAlwaysOnNames = new Set([...pinnedMcp, ...taskEnabledMcpToolNames]);
  const lazyMcpEnabled = (mcpTools?.length ?? 0) > 6;
  const lazyFilteredTools = filterToolsForLazyMcpLoad(profileFilteredTools, {
    taskEnabledServers: taskEnabledMcpServers,
    pinnedMcpToolNames: pinnedMcp,
    lazyMcpEnabled,
    disabledServerIds: disabledMcp,
    disabledToolsByServer: ctx.mcpDisabledToolsByServer
  });
  return { disabledMcp, pinnedMcp, mcpAlwaysOnNames, lazyMcpEnabled, lazyFilteredTools };
}
