import type { PresentationIcon } from "../contracts/presentation-types.js";
import { ANALYSIS_TOOLS_ICONS } from "./definitions/analysis-tools.js";
import { ARTIFACT_CREATE_TOOL_SCHEMAS_ICONS } from "./definitions/artifact-create-tool-schemas.js";
import { ARTIFACT_FRONTDOOR_TOOL_SCHEMAS_ICONS } from "./definitions/artifact-frontdoor-tool-schemas.js";
import { ARTIFACT_INSPECT_TOOL_SCHEMAS_ICONS } from "./definitions/artifact-inspect-tool-schemas.js";
import { ARTIFACT_MANAGE_TOOL_SCHEMAS_ICONS } from "./definitions/artifact-manage-tool-schemas.js";
import { BOOTSTRAP_STACK_TOOLS_ICONS } from "./definitions/bootstrap-stack-tools.js";
import { BROWSER_PANE_TOOLS_ICONS } from "./definitions/browser-pane-tools.js";
import { CHAT_CARD_TOOLS_ICONS } from "./definitions/chat-card-tools.js";
import { CHAT_PROJECT_TOOLS_ICONS } from "./definitions/chat-project-tools.js";
import { CHECKPOINT_TOOL_SCHEMAS_ICONS } from "./definitions/checkpoint-tool-schemas.js";
import { CONVERSATION_OUTLINE_TOOLS_ICONS } from "./definitions/conversation-outline-tools.js";
import { APP_STATUS_TOOLS_ICONS } from "./definitions/app-status-tools.js";
import { DEBUG_TOOLS_ICONS } from "./definitions/debug-tools.js";
import { DOCSYNC_TOOLS_ICONS } from "./definitions/docsync-tools.js";
import { EDIT_DOCUMENT_TOOLS_ICONS } from "./definitions/edit-document-tools.js";
import { EMAIL_DRAFT_TOOLS_ICONS } from "./definitions/email-draft-tools.js";
import { GIT_TOOLS_DEF_ICONS } from "./definitions/git-tools-def.js";
import { INLINE_WIDGET_TOOLS_ICONS } from "./definitions/inline-widget-tools.js";
import { MCP_TASK_TOOLS_ICONS } from "./definitions/mcp-task-tools.js";
import { MEMORY_TOOLS_ICONS } from "./definitions/memory-tools.js";
import { NAVIGATE_TOOL_SCHEMAS_ICONS } from "./definitions/navigate-tool-schemas.js";
import { NOTEBOOK_TOOL_SCHEMAS_ICONS } from "./definitions/notebook-tool-schemas.js";
import { PRESENTATION_TOOLS_ICONS } from "./definitions/presentation-tools.js";
import { PROJECT_KNOWLEDGE_TOOLS_ICONS } from "./definitions/project-knowledge-tools.js";
import { PROJECT_MAP_TOOLS_ICONS } from "./definitions/project-map-tools.js";
import { RUN_GOAL_TOOLS_ICONS } from "./definitions/run-goal-tools.js";
import { SESSION_MESSAGE_TOOLS_ICONS } from "./definitions/session-message-tools.js";
import { SHELL_TOOLS_ICONS } from "./definitions/shell-tools.js";
import { SKILL_TOOLS_ICONS } from "./definitions/skill-tools.js";
import { TODO_TOOLS_ICONS } from "./definitions/todo-tools.js";
import { USER_INPUT_TOOLS_ICONS } from "./definitions/user-input-tools.js";
import { WORKPLAN_TOOLS_ICONS } from "./definitions/workplan-tools.js";
import { WORKSPACE_QA_TOOL_SCHEMAS_ICONS } from "./definitions/workspace-qa-tool-schemas.js";
import { WORKSPACE_READ_TOOL_SCHEMAS_ICONS } from "./definitions/workspace-read-tool-schemas.js";
import { WORKSPACE_WRITE_TOOL_SCHEMAS_ICONS } from "./definitions/workspace-write-tool-schemas.js";
import { WEB_SEARCH_TOOL_DEFINITIONS_ICONS } from "./web/web-search-tool-definitions.js";

/**
 * Rail icon of every builtin tool, declared beside its definition. A name
 * missing here renders as the generic `tool` icon; the builtin inventory test
 * fails for it.
 */
export const BUILTIN_TOOL_ICONS: Readonly<Record<string, PresentationIcon>> = {
  ...ANALYSIS_TOOLS_ICONS,
  ...ARTIFACT_CREATE_TOOL_SCHEMAS_ICONS,
  ...ARTIFACT_INSPECT_TOOL_SCHEMAS_ICONS,
  ...ARTIFACT_MANAGE_TOOL_SCHEMAS_ICONS,
  ...ARTIFACT_FRONTDOOR_TOOL_SCHEMAS_ICONS,
  ...BOOTSTRAP_STACK_TOOLS_ICONS,
  ...BROWSER_PANE_TOOLS_ICONS,
  ...CHAT_CARD_TOOLS_ICONS,
  ...CHAT_PROJECT_TOOLS_ICONS,
  ...CHECKPOINT_TOOL_SCHEMAS_ICONS,
  ...CONVERSATION_OUTLINE_TOOLS_ICONS,
  ...APP_STATUS_TOOLS_ICONS,
  ...DOCSYNC_TOOLS_ICONS,
  ...EDIT_DOCUMENT_TOOLS_ICONS,
  ...EMAIL_DRAFT_TOOLS_ICONS,
  ...GIT_TOOLS_DEF_ICONS,
  ...INLINE_WIDGET_TOOLS_ICONS,
  ...MCP_TASK_TOOLS_ICONS,
  ...MEMORY_TOOLS_ICONS,
  ...NAVIGATE_TOOL_SCHEMAS_ICONS,
  ...DEBUG_TOOLS_ICONS,
  ...NOTEBOOK_TOOL_SCHEMAS_ICONS,
  ...PRESENTATION_TOOLS_ICONS,
  ...PROJECT_KNOWLEDGE_TOOLS_ICONS,
  ...PROJECT_MAP_TOOLS_ICONS,
  ...RUN_GOAL_TOOLS_ICONS,
  ...SESSION_MESSAGE_TOOLS_ICONS,
  ...SHELL_TOOLS_ICONS,
  ...SKILL_TOOLS_ICONS,
  ...TODO_TOOLS_ICONS,
  ...USER_INPUT_TOOLS_ICONS,
  ...WORKPLAN_TOOLS_ICONS,
  ...WORKSPACE_QA_TOOL_SCHEMAS_ICONS,
  ...WORKSPACE_READ_TOOL_SCHEMAS_ICONS,
  ...WORKSPACE_WRITE_TOOL_SCHEMAS_ICONS,
  ...WEB_SEARCH_TOOL_DEFINITIONS_ICONS
};
