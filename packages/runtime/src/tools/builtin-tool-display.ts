import { ANALYSIS_TOOLS_DISPLAY } from "./definitions/analysis-tools.display.js";
import { ARTIFACT_CREATE_TOOL_SCHEMAS_DISPLAY } from "./definitions/artifact-create-tool-schemas.display.js";
import { ARTIFACT_FRONTDOOR_TOOL_SCHEMAS_DISPLAY } from "./definitions/artifact-frontdoor-tool-schemas.display.js";
import { ARTIFACT_INSPECT_TOOL_SCHEMAS_DISPLAY } from "./definitions/artifact-inspect-tool-schemas.display.js";
import { ARTIFACT_MANAGE_TOOL_SCHEMAS_DISPLAY } from "./definitions/artifact-manage-tool-schemas.display.js";
import { BOOTSTRAP_STACK_TOOLS_DISPLAY } from "./definitions/bootstrap-stack-tools.display.js";
import { BROWSER_PANE_TOOLS_DISPLAY } from "./definitions/browser-pane-tools.display.js";
import { CHAT_CARD_TOOLS_DISPLAY } from "./definitions/chat-card-tools.display.js";
import { CHAT_PROJECT_TOOLS_DISPLAY } from "./definitions/chat-project-tools.display.js";
import { CHECKPOINT_TOOL_SCHEMAS_DISPLAY } from "./definitions/checkpoint-tool-schemas.display.js";
import { CONVERSATION_OUTLINE_TOOLS_DISPLAY } from "./definitions/conversation-outline-tools.display.js";
import { APP_STATUS_TOOLS_DISPLAY } from "./definitions/app-status-tools.display.js";
import { DOCSYNC_TOOLS_DISPLAY } from "./definitions/docsync-tools.display.js";
import { EDIT_DOCUMENT_TOOLS_DISPLAY } from "./definitions/edit-document-tools.display.js";
import { EMAIL_DRAFT_TOOLS_DISPLAY } from "./definitions/email-draft-tools.display.js";
import { GIT_TOOLS_DEF_DISPLAY } from "./definitions/git-tools-def.display.js";
import { INLINE_WIDGET_TOOLS_DISPLAY } from "./definitions/inline-widget-tools.display.js";
import { MCP_TASK_TOOLS_DISPLAY } from "./definitions/mcp-task-tools.display.js";
import { MEMORY_TOOLS_DISPLAY } from "./definitions/memory-tools.display.js";
import { NAVIGATE_TOOL_SCHEMAS_DISPLAY } from "./definitions/navigate-tool-schemas.display.js";
import { DEBUG_TOOLS_DISPLAY } from "./definitions/debug-tools.display.js";
import { NOTEBOOK_TOOL_SCHEMAS_DISPLAY } from "./definitions/notebook-tool-schemas.display.js";
import { PRESENTATION_TOOLS_DISPLAY } from "./definitions/presentation-tools.display.js";
import { PROJECT_KNOWLEDGE_TOOLS_DISPLAY } from "./definitions/project-knowledge-tools.display.js";
import { PROJECT_MAP_TOOLS_DISPLAY } from "./definitions/project-map-tools.display.js";
import { RUN_GOAL_TOOLS_DISPLAY } from "./definitions/run-goal-tools.display.js";
import { SESSION_MESSAGE_TOOLS_DISPLAY } from "./definitions/session-message-tools.display.js";
import { SHELL_TOOLS_DISPLAY } from "./definitions/shell-tools.display.js";
import { SKILL_TOOLS_DISPLAY } from "./definitions/skill-tools.display.js";
import { TODO_TOOLS_DISPLAY } from "./definitions/todo-tools.display.js";
import { USER_INPUT_TOOLS_DISPLAY } from "./definitions/user-input-tools.display.js";
import { WORKPLAN_TOOLS_DISPLAY } from "./definitions/workplan-tools.display.js";
import { WORKSPACE_QA_TOOL_SCHEMAS_DISPLAY } from "./definitions/workspace-qa-tool-schemas.display.js";
import { WORKSPACE_READ_TOOL_SCHEMAS_DISPLAY } from "./definitions/workspace-read-tool-schemas.display.js";
import { WORKSPACE_WRITE_TOOL_SCHEMAS_DISPLAY } from "./definitions/workspace-write-tool-schemas.display.js";
import { WEB_SEARCH_TOOL_DEFINITIONS_DISPLAY } from "./web/web-search-tool-definitions.display.js";
import type { ToolDisplayCard } from "./definitions/tool-display-card.js";

/** Display card of every builtin tool, merged from the `.display.ts` file beside each definition file. */
export const BUILTIN_TOOL_DISPLAY: Readonly<Record<string, ToolDisplayCard>> = {
  ...ANALYSIS_TOOLS_DISPLAY,
  ...ARTIFACT_CREATE_TOOL_SCHEMAS_DISPLAY,
  ...ARTIFACT_INSPECT_TOOL_SCHEMAS_DISPLAY,
  ...ARTIFACT_MANAGE_TOOL_SCHEMAS_DISPLAY,
  ...ARTIFACT_FRONTDOOR_TOOL_SCHEMAS_DISPLAY,
  ...BOOTSTRAP_STACK_TOOLS_DISPLAY,
  ...BROWSER_PANE_TOOLS_DISPLAY,
  ...CHAT_CARD_TOOLS_DISPLAY,
  ...CHAT_PROJECT_TOOLS_DISPLAY,
  ...CHECKPOINT_TOOL_SCHEMAS_DISPLAY,
  ...CONVERSATION_OUTLINE_TOOLS_DISPLAY,
  ...APP_STATUS_TOOLS_DISPLAY,
  ...DOCSYNC_TOOLS_DISPLAY,
  ...EDIT_DOCUMENT_TOOLS_DISPLAY,
  ...EMAIL_DRAFT_TOOLS_DISPLAY,
  ...GIT_TOOLS_DEF_DISPLAY,
  ...INLINE_WIDGET_TOOLS_DISPLAY,
  ...MCP_TASK_TOOLS_DISPLAY,
  ...MEMORY_TOOLS_DISPLAY,
  ...NAVIGATE_TOOL_SCHEMAS_DISPLAY,
  ...DEBUG_TOOLS_DISPLAY,
  ...NOTEBOOK_TOOL_SCHEMAS_DISPLAY,
  ...PRESENTATION_TOOLS_DISPLAY,
  ...PROJECT_KNOWLEDGE_TOOLS_DISPLAY,
  ...PROJECT_MAP_TOOLS_DISPLAY,
  ...RUN_GOAL_TOOLS_DISPLAY,
  ...SESSION_MESSAGE_TOOLS_DISPLAY,
  ...SHELL_TOOLS_DISPLAY,
  ...SKILL_TOOLS_DISPLAY,
  ...TODO_TOOLS_DISPLAY,
  ...USER_INPUT_TOOLS_DISPLAY,
  ...WORKPLAN_TOOLS_DISPLAY,
  ...WORKSPACE_QA_TOOL_SCHEMAS_DISPLAY,
  ...WORKSPACE_READ_TOOL_SCHEMAS_DISPLAY,
  ...WORKSPACE_WRITE_TOOL_SCHEMAS_DISPLAY,
  ...WEB_SEARCH_TOOL_DEFINITIONS_DISPLAY
};

export function toolDisplayCard(toolName: string): ToolDisplayCard | undefined {
  return Object.hasOwn(BUILTIN_TOOL_DISPLAY, toolName) ? BUILTIN_TOOL_DISPLAY[toolName] : undefined;
}
