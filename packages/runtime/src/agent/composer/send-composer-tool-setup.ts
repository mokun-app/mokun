/**
 * Per-submit tool setup extracted from AgentController.sendComposer: seeds MCP
 * servers the user or an active skill declared, and builds the router/sub-agent
 * tool sets the turn uses.
 *
 * There is no chat intent router: the chat builtin surface is fixed
 * (`tools/chat-tool-surface.ts`), so nothing here reads the user's wording to
 * decide which tools exist. MCP is the one lazy surface — composer pins and a
 * skill's `mcp_servers:` seed it; the model loads the rest via
 * `enable_mcp_server`.
 */

import { filterMcpServersToPool, mcpActivationPoolFromTools } from "../../tools/mcp-tool-policy.js";
import { ensureSkillOutputDirs } from "../../skills/skill-output-paths.js";
import type { ToolDescriptor } from "../sub-agent.js";
import type { SendComposerHost } from "./send-composer-host.js";
import { matchDeclaredMcpServersToPool } from "../../skills/skill-tool-vocabulary-declared.js";

export interface SubmitToolSetupInput {
  modelText: string;
  skillActive: boolean;
  /** Composer MCP picker for this message — replaces the session's MCP pins. */
  chatMcpServersOverride?: string[];
}

export interface SubmitToolSetupResult {
  routerTools: ToolDescriptor[];
  subAgentTools: ToolDescriptor[];
}

export async function prepareSubmitTools(
  host: SendComposerHost,
  input: SubmitToolSetupInput
): Promise<SubmitToolSetupResult> {
  const { modelText, skillActive, chatMcpServersOverride } = input;

  const activeSkills = host.deps.skillService?.getActiveSkillSnapshots?.() ?? [];
  if (host.deps.skillService?.getActiveSkillOutputPolicy?.().suppressArtifactTools) {
    ensureSkillOutputDirs(host.deps.workspaceRoot);
  }

  // MCP seeds: composer pins (session-scoped) + the active skill's declared
  // servers. Seeds only ADD to the task-enabled set — already-loaded servers
  // stay until compaction so a pin-off never rewrites the warm tool block.
  const pool = mcpActivationPoolFromTools(host.deps.mcpTools, host.deps.mcpDisabledServerNames);
  if (chatMcpServersOverride !== undefined) {
    const pins = host.getSessionComposerMcpPins();
    pins.clear();
    for (const id of filterMcpServersToPool(chatMcpServersOverride, pool)) pins.add(id);
  }
  const rawPins =
    chatMcpServersOverride !== undefined
      ? chatMcpServersOverride
      : host.getSessionComposerMcpPins().size > 0
        ? [...host.getSessionComposerMcpPins()]
        : (host.deps.getChatMcpServers?.() ?? []);
  const skillDeclaredMcpServers = skillActive
    ? matchDeclaredMcpServersToPool(
        host.deps.skillService?.getActiveSkillDeclaredMcpServers?.() ?? [],
        pool
      )
    : [];
  const taskEnabledMcpServers = host.getTaskEnabledMcpServers();
  for (const server of [...filterMcpServersToPool(rawPins, pool), ...skillDeclaredMcpServers]) {
    taskEnabledMcpServers.add(server);
  }

  host.store.setState((prev) => ({
    ...prev,
    activeSkills: activeSkills.length > 0 ? activeSkills : undefined
  }));

  const { routerTools, subAgentTools } = await host.prepareTools(modelText);
  return { routerTools, subAgentTools };
}
