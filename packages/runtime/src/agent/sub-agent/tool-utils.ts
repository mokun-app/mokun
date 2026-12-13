import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";
import { getToolEffects } from "../../tools/tool-effects.js";
import {
  OBSERVE_ONLY_BUILTIN_TOOLS,
  toolCallDeclaredReadOnly
} from "../../tools/tool-effects-read-only.js";
import { isReadOnlyShellCall } from "../../permissions/approval-mode.js";
import { parseMcpServerId } from "../../tools/mcp-tool-policy.js";
import type { SubAgentType, ToolDescriptor } from "./types.js";

/**
 * Tools excluded from all sub-agents: no recursion into more sub-agents.
 */
export const SUBAGENT_EXCLUDED_TOOLS = new Set(["spawn_subagent", "subagent_task"]);

/**
 * An `explore` agent is offered a tool only when a call to it can be declared
 * read-only: a read-only builtin, a row whose plain call does not mutate or
 * that resolves per call (`exploreCallReadOnly` refuses the writing calls), or
 * an MCP tool its server declared read-only (`readOnlyHint`, or a
 * host-declared read-only server such as Mokun's own code index). A tool with
 * no declaration is withheld, as is a builtin that runs project code or writes
 * a store: the call-time check (`exploreCallReadOnly`) refuses it, so it is
 * offered by the same list that admits it.
 */
function exploreMayOffer(tool: ToolDescriptor): boolean {
  if (parseMcpServerId(tool.name) !== null) return tool.readOnly === true;
  const row = getToolEffects(tool.name);
  if (row) return Boolean(row.resolveCall) || toolCallDeclaredReadOnly(tool.name, {});
  return OBSERVE_ONLY_BUILTIN_TOOLS.has(tool.name);
}

/** Filter the parent's tools for a sub-agent type. */
export function filterToolsForRole(tools: ToolDescriptor[], role: SubAgentType): ToolDescriptor[] {
  return tools.filter((t) => {
    if (SUBAGENT_EXCLUDED_TOOLS.has(t.name)) return false;
    if (role === "general") return true;
    return exploreMayOffer(t);
  });
}

/**
 * Per-call half of the `explore` contract: only a call DECLARED read-only runs
 * (selector frontdoors such as `git` or `browser` declare it per call; a shell
 * command must be provably inspect-only). An offered MCP tool is read-only by
 * its server's declaration, which the offer already checked.
 */
export function exploreCallReadOnly(toolName: string, argumentsJson: string): boolean {
  return (
    toolCallDeclaredReadOnly(toolName, argumentsJson, { isMcpToolReadOnly: () => true }) ||
    isReadOnlyShellCall(toolName, argumentsJson)
  );
}

/**
 * Convert internal tool descriptors to ProviderToolDefinition format,
 * filtering out excluded tools and applying role-based constraints.
 */
export function buildToolDefinitions(
  tools: ToolDescriptor[],
  role: SubAgentType
): ProviderToolDefinition[] {
  return filterToolsForRole(tools, role).map(
    (t): ProviderToolDefinition => ({
      type: "function",
      function: {
        name: t.name,
        ...(t.description ? { description: t.description } : {}),
        ...(t.parameters ? { parameters: t.parameters } : {})
      }
    })
  );
}
