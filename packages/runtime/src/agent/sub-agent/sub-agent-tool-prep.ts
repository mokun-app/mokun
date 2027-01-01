/**
 * Sub-agent tool preparation: reranks the parent's tool set against the
 * sub-agent's specific goal (instead of the parent user message), pins
 * workspace/shell primitives and host-pinned MCP tools unconditionally, and
 * builds the provider tool definitions + the executable-tool lookup map.
 * Rerank results are cached per (goal, tool set, topN, pinned set).
 */

import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";
import { rerankTools } from "../../tools/tool-reranker.js";
import { buildToolDefinitions, filterToolsForRole } from "./tool-utils.js";
import { skillDeclaredToolMatches } from "../../skills/skill-tool-vocabulary-declared.js";
import type { SubAgentConfig, ToolDescriptor } from "./types.js";

// Cache for tool reranking results — avoids re-ranking for identical goals and tool sets.
// Key: `${goal}|${sortedToolNames}|${topN}|${sortedExtraAlwaysOn}`
// Value: ordered tool names that passed the ranking filter.
const rerankCache = new Map<string, string[]>();
const RERANK_CACHE_MAX = 200; // @provenance cap

function rememberRerankResult(key: string, rankedToolNames: string[]): void {
  if (rerankCache.has(key)) {
    rerankCache.delete(key);
  } else if (rerankCache.size >= RERANK_CACHE_MAX) {
    const oldest = rerankCache.keys().next().value;
    if (oldest !== undefined) rerankCache.delete(oldest);
  }
  rerankCache.set(key, rankedToolNames);
}

function getRerankCacheKey(
  goal: string,
  toolNames: string[],
  topN: number,
  extraAlwaysOn: string[] | undefined
): string {
  return `${goal}|${[...toolNames].sort().join(",")}|${topN}|${[...(extraAlwaysOn || [])].sort().join(",")}`;
}

/**
 * Rerank `config.parentTools` against `config.goal` and build the sub-agent's
 * provider tool definitions plus the name → ToolDescriptor lookup used for
 * execution. parentTools was already budget-capped by agent-controller; a
 * tighter cap (26) is applied here to reduce tool-schema overhead in the
 * sub-agent's prompt while keeping workspace/shell tools and host-pinned MCP
 * tools unconditionally.
 */
export function prepareSubAgentTools(config: SubAgentConfig): {
  toolDefinitions: ProviderToolDefinition[];
  executableTools: Map<string, ToolDescriptor>;
} {
  // We project to plain RankableTool shapes for scoring (avoids the exactOptionalPropertyTypes
  // incompatibility between ToolDescriptor.execute (required) and RankableTool.execute (optional)),
  // then recover the original ToolDescriptor objects via a name Map.
  const toolsByName = new Map(config.parentTools.map((t) => [t.name, t]));
  const toolNames = config.parentTools.map((t) => t.name);

  // MCP the host declared (user pins, servers this session loaded) stays;
  // every other MCP tool competes in the goal rerank.
  const mcpToolNames = config.parentTools.filter((t) => t.pinned === true).map((t) => t.name);
  const extraAlwaysOn = [
    "workspace_create",
    "workspace_append",
    "workspace_replace",
    "workspace_replace_symbol",
    "workspace_rename_symbol",
    "workspace_edit_anchored",
    "workspace_read",
    "workspace_ls",
    "workspace_search",
    "shell_exec",
    "shell_start",
    "shell_task",
    "git",
    "workplan",
    "web_search",
    "web_fetch",
    ...mcpToolNames
  ];
  const topN = 26;

  // A named agent declared its tools: that list is the set, no goal rerank.
  const declared = config.definition?.tools;
  if (declared) {
    const allowed = new Set(declared);
    return offerTools(
      filterToolsForRole(
        config.parentTools.filter((t) => allowed.has(t.name)),
        config.agentType
      ),
      config
    );
  }

  // Check cache first — avoid re-ranking for identical goals and tool sets.
  const cacheKey = getRerankCacheKey(config.goal, toolNames, topN, extraAlwaysOn);
  let rankedToolNames: string[];

  if (rerankCache.has(cacheKey)) {
    rankedToolNames = rerankCache.get(cacheKey)!;
  } else {
    const reranked = rerankTools(
      config.goal,
      config.parentTools.map((t) => ({
        name: t.name,
        ...(t.description !== undefined ? { description: t.description } : {}),
        ...(t.parameters !== undefined ? { parameters: t.parameters } : {})
      })),
      { topN, extraAlwaysOn }
    );
    rankedToolNames = reranked.map((rt) => rt.name);
    rememberRerankResult(cacheKey, rankedToolNames);
  }

  const goalRankedTools = rankedToolNames
    .map((name) => toolsByName.get(name))
    .filter((t): t is ToolDescriptor => t !== undefined);

  return offerTools(filterToolsForRole(goalRankedTools, config.agentType), config);
}

/** Whether the agent's own file takes this tool away (`disallowedTools`). */
export function agentDisallowsTool(
  config: Pick<SubAgentConfig, "definition">,
  toolName: string
): boolean {
  return (config.definition?.disallowedTools ?? []).some((declared) =>
    skillDeclaredToolMatches(declared, toolName)
  );
}

/**
 * The offered set is also the executable set: a call to a tool outside it (a
 * parent tool the rerank dropped, a writer withheld from `explore`, one the
 * agent's file disallows) is refused.
 */
function offerTools(
  candidates: ToolDescriptor[],
  config: SubAgentConfig
): { toolDefinitions: ProviderToolDefinition[]; executableTools: Map<string, ToolDescriptor> } {
  const tools = candidates.filter((tool) => !agentDisallowsTool(config, tool.name));
  return {
    toolDefinitions: buildToolDefinitions(tools, config.agentType),
    executableTools: new Map(tools.map((t) => [t.name, t]))
  };
}
