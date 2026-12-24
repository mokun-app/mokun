/**
 * Tool definitions for the LLM agent loop.
 */

import type { ProviderToolDefinition } from "../provider/openai-compatible-gateway.js";
import { CONVERSATION_OUTLINE_TOOLS } from "./definitions/conversation-outline-tools.js";
import { CHAT_CARD_TOOLS } from "./definitions/chat-card-tools.js";
import { EMAIL_DRAFT_TOOLS } from "./definitions/email-draft-tools.js";
import { BROWSER_PANE_TOOLS } from "./definitions/browser-pane-tools.js";

import { FILE_TOOLS } from "./definitions/file-tools.js";
import { SHELL_TOOLS } from "./definitions/shell-tools.js";
import { GIT_TOOLS } from "./definitions/git-tools-def.js";
import { MEMORY_TOOLS } from "./definitions/memory-tools.js";
import { TODO_TOOLS } from "./definitions/todo-tools.js";
import { USER_INPUT_TOOLS } from "./definitions/user-input-tools.js";
import { RUN_GOAL_TOOLS } from "./definitions/run-goal-tools.js";
import { SESSION_MESSAGE_TOOLS } from "./definitions/session-message-tools.js";
import { SKILL_TOOLS } from "./definitions/skill-tools.js";
import { PRESENTATION_TOOLS } from "./definitions/presentation-tools.js";
import { EDIT_DOCUMENT_TOOLS } from "./definitions/edit-document-tools.js";
import { ANALYSIS_TOOLS } from "./definitions/analysis-tools.js";
import { PROJECT_KNOWLEDGE_TOOLS } from "./definitions/project-knowledge-tools.js";
import { NAVIGATE_TOOLS } from "./definitions/navigate-tool-schemas.js";
import { DOCSYNC_TOOLS } from "./definitions/docsync-tools.js";
import { CHAT_PROJECT_TOOLS } from "./definitions/chat-project-tools.js";
import { PROJECT_MAP_TOOLS } from "./definitions/project-map-tools.js";
import { WORKPLAN_TOOLS } from "./definitions/workplan-tools.js";
import { BOOTSTRAP_STACK_TOOLS } from "./definitions/bootstrap-stack-tools.js";
import { INLINE_WIDGET_TOOLS } from "./definitions/inline-widget-tools.js";
import { MCP_TASK_TOOLS } from "./definitions/mcp-task-tools.js";
import { APP_STATUS_TOOLS } from "./definitions/app-status-tools.js";
import { createWebSearchToolDefinitions } from "./web/web-search.js";

// ---------------------------------------------------------------------------
// Tool schemas – these tell the model what it can do.
// ---------------------------------------------------------------------------

/**
 * Planning surface: the unified `workplan` tool.
 */
export function planningToolSurface(): ProviderToolDefinition[] {
  return [...WORKPLAN_TOOLS];
}

export const BUILTIN_TOOLS: ProviderToolDefinition[] = [
  ...FILE_TOOLS,
  ...SHELL_TOOLS,
  ...GIT_TOOLS,
  ...MEMORY_TOOLS,
  ...PROJECT_KNOWLEDGE_TOOLS,
  ...NAVIGATE_TOOLS,
  ...DOCSYNC_TOOLS,
  ...CHAT_PROJECT_TOOLS,
  ...PROJECT_MAP_TOOLS,
  ...planningToolSurface(),
  ...BOOTSTRAP_STACK_TOOLS,
  ...TODO_TOOLS,
  ...USER_INPUT_TOOLS,
  ...RUN_GOAL_TOOLS,
  ...SESSION_MESSAGE_TOOLS,
  ...CONVERSATION_OUTLINE_TOOLS,
  ...EMAIL_DRAFT_TOOLS,
  ...CHAT_CARD_TOOLS,
  ...BROWSER_PANE_TOOLS,
  ...INLINE_WIDGET_TOOLS,
  ...SKILL_TOOLS,
  ...PRESENTATION_TOOLS,
  ...EDIT_DOCUMENT_TOOLS,
  ...ANALYSIS_TOOLS,
  ...MCP_TASK_TOOLS,
  ...createWebSearchToolDefinitions().map((def) => ({
    type: "function" as const,
    function: def
  })),
  ...APP_STATUS_TOOLS
];
