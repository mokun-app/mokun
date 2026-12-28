/**
 * Activity labels for sessions, integrations, memory, skills, project chats and sub-agents, as display-catalog phrases. Split out of `tool-labels.ts` by tool
 * family; `undefined` means "not a tool of this family".
 */

import { debugLabelPhrase } from "./tool-labels-debug.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { phrase, textPhrase } from "../../../display-catalog/render-phrase.js";
import { mcpLabelParts, type McpToolParts } from "../mcp-result-records.js";
import { extractPath, extractQuery, stringArg } from "./tool-label-args.js";
import { outlineToolLabelPhrase } from "./tool-labels-outline.js";
import { resolveEffectiveSessionToolName } from "../../../tools/session-actions.js";
import { truncate } from "../../../utils/text-utils.js";

export function agentToolLabelPhrase(
  toolName: string,
  parsedArgs: Record<string, unknown>
): DisplayPhrase | undefined {
  const sessionLabel = sessionToolLabelPhrase(toolName, parsedArgs);
  if (sessionLabel !== undefined) return sessionLabel;
  const integrationLabel = integrationToolLabelPhrase(toolName, parsedArgs);
  if (integrationLabel !== undefined) return integrationLabel;
  const familyLabel =
    memorySkillLabelPhrase(toolName, parsedArgs) ??
    projectLabelPhrase(toolName, parsedArgs) ??
    subAgentLabelPhrase(toolName, parsedArgs) ??
    debugLabelPhrase(toolName, parsedArgs);
  if (familyLabel !== undefined) return familyLabel;
  switch (toolName) {
    case "request_user_input":
      return phrase("label.asking_for_input");
    case "request_run_goal": {
      const goal = typeof parsedArgs.goal === "string" ? parsedArgs.goal.trim() : "";
      return goal
        ? phrase("label.switching_run_goal_to", { goal })
        : phrase("label.switching_run_goal");
    }
    case "search_docs": {
      const query = extractQuery(parsedArgs);
      return query ? phrase("label.searching_docs_for", { query }) : phrase("label.searching_docs");
    }
    case "run_analysis":
      return phrase("label.running_analysis");
    case "read_terminal":
      return phrase("label.reading_your_terminal");
    default:
      return undefined;
  }
}

/** Memory, todo and skill steps. */
function memorySkillLabelPhrase(
  toolName: string,
  parsedArgs: Record<string, unknown>
): DisplayPhrase | undefined {
  switch (toolName) {
    case "synthesize_skill":
      return phrase("label.synthesizing_skill");
    case "extract_memory":
      return phrase("label.saving_memory");
    case "recall_memories": {
      const query = extractQuery(parsedArgs);
      return query
        ? phrase("label.recalling_memories_for", { query })
        : phrase("label.recalling_memories");
    }
    case "update_todo_list":
      return phrase("label.updating_todos");
    case "load_skill": {
      const skill = typeof parsedArgs?.name === "string" ? parsedArgs.name.trim() : "";
      return skill ? phrase("label.loading_skill_named", { skill }) : phrase("label.loading_skill");
    }
    case "mokun_app_status":
      return phrase("label.checking_app_status");
    case "read_skill_file": {
      const path = extractPath(parsedArgs);
      return path
        ? phrase("label.reading_skill_file_path", { path })
        : phrase("label.reading_skill_file");
    }
    default:
      return undefined;
  }
}

/** Project chats, documents, instructions and knowledge. */
function projectLabelPhrase(
  toolName: string,
  parsedArgs: Record<string, unknown>
): DisplayPhrase | undefined {
  switch (toolName) {
    case "list_project_chats": {
      const query = typeof parsedArgs?.query === "string" ? parsedArgs.query.trim() : "";
      return query
        ? phrase("label.searching_project_chats_for", { query: truncate(query, 60, "") })
        : phrase("label.listing_project_chats");
    }
    case "read_project_chat":
      return phrase("label.reading_project_chat");
    case "list_project_documents":
      return phrase("label.listing_project_documents");
    case "save_project_document": {
      const path = extractPath(parsedArgs);
      return path
        ? phrase("label.saving_to_project_documents", { path })
        : phrase("label.saving_project_document");
    }
    case "update_project_instructions":
      return phrase("label.updating_project_instructions");
    case "search_project_knowledge": {
      const query = extractQuery(parsedArgs);
      return query
        ? phrase("label.searching_project_knowledge_for", { query })
        : phrase("label.searching_project_knowledge");
    }
    default:
      return undefined;
  }
}

/** Spawning and steering sub-agents. */
function subAgentLabelPhrase(
  toolName: string,
  parsedArgs: Record<string, unknown>
): DisplayPhrase | undefined {
  switch (toolName) {
    case "spawn_subagent": {
      const brief =
        stringArg(parsedArgs.description) ??
        stringArg(parsedArgs.prompt) ??
        stringArg(parsedArgs.goal);
      return phrase("label.spawning", {
        type: parsedArgs.agent_type === "explore" ? "explore" : "general",
        background: parsedArgs.background === true ? 1 : 0,
        ...(brief ? { brief: truncate(brief, 50, "") } : {})
      });
    }
    case "subagent_task": {
      const agent = typeof parsedArgs.agent_id === "string" ? { agent: parsedArgs.agent_id } : {};
      switch (parsedArgs.action) {
        case "message":
          return phrase("label.messaging_agent", agent);
        case "wait":
          return phrase("label.waiting_for_agent", agent);
        case "stop":
          return phrase("label.stopping_agent", agent);
        default:
          return phrase("label.listing_subagents");
      }
    }
    default:
      return undefined;
  }
}

/** The step label of a session tool (the `session` frontdoor reads as its action's tool); undefined for any other tool. */
function sessionToolLabelPhrase(
  toolName: string,
  args: Record<string, unknown>
): DisplayPhrase | undefined {
  switch (resolveEffectiveSessionToolName(toolName, args)) {
    case "list_sessions":
    case "session":
      return phrase("label.listing_sessions");
    case "read_session":
      return phrase("label.reading_session");
    case "send_session_message":
      return phrase("label.messaging_another_session");
    case "suggest_side_task":
      return outlineToolLabelPhrase("suggest_side_task", args);
    default:
      return undefined;
  }
}

/** The MCP task tools: loading a server, searching integrations, one call, a chained program. */
function integrationToolLabelPhrase(
  toolName: string,
  parsedArgs: Record<string, unknown>
): DisplayPhrase | undefined {
  switch (toolName) {
    case "enable_mcp_server": {
      const server = typeof parsedArgs.server === "string" ? parsedArgs.server.trim() : "";
      return server
        ? phrase("label.enabling_mcp_named", { server })
        : phrase("label.enabling_mcp_server");
    }
    case "search_mcp_tools": {
      const query = extractQuery(parsedArgs);
      return query
        ? phrase("label.searching_integrations_for", { query: truncate(query, 60, "") })
        : phrase("label.searching_integrations");
    }
    case "call_mcp_tool": {
      const target = typeof parsedArgs.name === "string" ? parsedArgs.name.trim() : "";
      if (!target) return phrase("label.running_integration_tool");
      const [server = "", ...rest] = target.split("/");
      return rest.length > 0
        ? textPhrase(mcpToolLabel(server, rest.join("/")))
        : phrase("label.connecting_server", { server });
    }
    case "run_mcp_script":
      return phrase("label.running_integration_script");
    default:
      return undefined;
  }
}

/** `Linear: List issues` for a server id and one of its raw tool names. */
export function mcpToolLabel(serverId: string, rawToolName: string): string {
  return mcpPartsLabel(mcpLabelParts(serverId, rawToolName));
}

export function mcpPartsLabel({ server, words }: McpToolParts): string {
  const action = words.join(" ");
  return action ? `${server}: ${action.charAt(0).toUpperCase()}${action.slice(1)}` : server;
}
