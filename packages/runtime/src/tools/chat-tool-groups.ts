/**
 * Chat capability CATALOG. Every group below is always on the chat surface
 * (`chat-tool-surface.ts` cold-pins their union); the grouping only describes
 * capabilities — GUI hint, skill declared-tool resolution, usage attribution.
 * Nothing here decides what a turn offers.
 */
export type ChatToolGroupId =
  | "files"
  | "web"
  | "artifacts"
  | "word"
  | "spreadsheets"
  | "presentations"
  | "office_edits"
  | "analysis"
  | "tasks"
  | "code"
  | "integrations";

export const CHAT_TOOL_GROUP_ORDER: ChatToolGroupId[] = [
  "files",
  "web",
  "artifacts",
  "word",
  "spreadsheets",
  "presentations",
  "office_edits",
  "analysis",
  "tasks",
  "code",
  "integrations"
];

export const CHAT_TOOL_GROUP_LABELS: Record<ChatToolGroupId, string> = {
  files: "Files",
  web: "Web",
  artifacts: "Artifacts",
  word: "Word",
  spreadsheets: "Excel",
  presentations: "PowerPoint",
  office_edits: "Edit Office files",
  analysis: "Data analysis",
  tasks: "Tasks",
  /** Id stays `code` for skill declarations; product label is Shell & Verify. */
  code: "Shell & Verify",
  integrations: "Integrations"
};

// ─── Files group ────────────────────────────────────────────────────────────
// Chat Files is read / search / light write / knowledge / skills — not the IDE.
// Symbol/SCIP/refactor tools stay in the code-mode capability pool only.

/** Read & search the workspace, skills, structured user questions. */
export const CHAT_FILES_BASE = [
  "workspace_pwd",
  "workspace_read",
  "workspace_ls",
  "workspace_search",
  // Structural search rides text/search phrasing ("find every catch block"), not
  // an IDE group — keep it on Files so those queries stay reachable in chat.
  "workspace_search_structural",
  "read_skill_file",
  "load_skill",
  "mokun_app_status",
  "synthesize_skill",
  "request_user_input",
  "request_run_goal",
  "session",
  "mark_chapter",
  "draft_email",
  "suggest_followups",
  "show_places"
] as const;

/**
 * Create / light-edit plain files (incl. skill_output when artifacts are suppressed).
 * Surgical replace stays here so skill-owned HTML is still patchable without the
 * IDE symbol surface.
 */
export const CHAT_FILES_WRITE = [
  "workspace_create",
  "workspace_append",
  "workspace_delete",
  "workspace_move",
  "workspace_replace",
  "workspace_edit_anchored"
] as const;

/** Long-term memory — a core capability of every chat turn (and the companion). */
export const CHAT_FILES_MEMORY = ["extract_memory", "recall_memories"] as const;

/** Semantic retrieval over the knowledge index (documents AND workspace source). */
export const CHAT_FILES_KNOWLEDGE_SEARCH = ["search_project_knowledge", "search_docs"] as const;

/** Project knowledge base + documents + instructions. */
export const CHAT_FILES_KNOWLEDGE = [
  ...CHAT_FILES_KNOWLEDGE_SEARCH,
  "list_project_chats",
  "read_project_chat",
  "list_project_documents",
  "save_project_document",
  "update_project_instructions"
] as const;

export const CHAT_FILES_GROUP = [
  ...CHAT_FILES_BASE,
  ...CHAT_FILES_WRITE,
  ...CHAT_FILES_MEMORY,
  ...CHAT_FILES_KNOWLEDGE
] as const;

// ─── Web group ───────────────────────────────────────────────────────────────
// Gallery / search-result widgets ship with Web. `create_inline_widget` is also
// in Artifacts for dashboard turns; skill→group resolution prefers Web when the
// skill declares only the widget (see resolveChatToolGroupsForToolNames).

export const CHAT_WEB_GROUP = [
  "web_search",
  "web_fetch",
  "deep_research",
  "download_file",
  "web_monitor",
  "create_inline_widget",
  "browser"
] as const;

/** Web lookup slice — the iOS companion allowlist (lookup-only on the phone). */
export const CHAT_WEB_LOOKUP_GROUP = ["web_search", "web_fetch"] as const;

// ─── Artifacts group ─────────────────────────────────────────────────────────
// Create vs manage slices document membership.
// Single-HTML fix loops: read + replace/anchored beside patch/update_artifact.

/** Create new artifacts — templates, creators, validation, file writers. */
export const CHAT_ARTIFACT_CREATE = [
  "get_artifact_craft",
  "create_artifact",
  "create_inline_widget",
  "validate_artifact",
  "workspace_create",
  "workspace_append",
  "create_whiteboard_artifact"
] as const;

/** Inspect & modify existing artifacts — membership slice of CHAT_ARTIFACT_GROUP. */
export const CHAT_ARTIFACT_MANAGE = [
  "list_artifacts",
  "read_artifact",
  // Freestyle HTML under artifacts/ often uses workspace_read, not read_artifact.
  "workspace_read",
  "update_artifact",
  "patch_artifact",
  "workspace_replace",
  "workspace_edit_anchored"
] as const;

export const CHAT_ARTIFACT_GROUP = [...CHAT_ARTIFACT_CREATE, ...CHAT_ARTIFACT_MANAGE] as const;

// ─── Office groups (one schema each — Word / Excel / PowerPoint stay split) ──
// Real Office files are deterministic renderers with full JSON schemas — the
// grammar constrains small models' specs, so these schemas are never slimmed.

export const CHAT_DOCUMENT_WORD = ["create_document", "get_artifact_craft"] as const;
export const CHAT_DOCUMENT_SPREADSHEET = ["create_spreadsheet"] as const;
export const CHAT_DOCUMENT_PRESENTATION = ["create_presentation"] as const;
/** One edit contract for existing .docx / .xlsx / .pptx files (surgical ops). */
export const CHAT_DOCUMENT_EDIT = ["edit_document"] as const;
export const CHAT_DOCUMENT_GROUP = [
  ...CHAT_DOCUMENT_WORD,
  ...CHAT_DOCUMENT_SPREADSHEET,
  ...CHAT_DOCUMENT_PRESENTATION,
  ...CHAT_DOCUMENT_EDIT
] as const;

// ─── Analysis and task groups ────────────────────────────────────────────────

export const CHAT_ANALYSIS_GROUP = ["run_analysis"] as const;
export const CHAT_TASK_GROUP = ["update_todo_list"] as const;

// ─── Shell & Verify group (id: `code`) ───────────────────────────────────────
// Chat keeps shell + browser verify for skills and HTML artifact QA. Git,
// planning, and the heavy project-QA suite stay code-mode only. Without a
// browser, browser verify runs the static web smoke itself (static_fallback),
// and every chat HTML write gets a host render check — so the standalone
// smoke tool stays off the chat wire, as it does in code mode.

/** Run commands & read their output. */
export const CHAT_CODE_SHELL = ["shell_exec", "shell_start", "shell_task"] as const;

/** Browser verify for chat HTML dashboards and local pages. */
export const CHAT_CODE_VERIFY = ["workspace_browser_verify"] as const;

export const CHAT_CODE_GROUP = [...CHAT_CODE_SHELL, ...CHAT_CODE_VERIFY] as const;

// ─── Integrations group ───────────────────────────────────────────────────────
// Fixed MCP front door: search connected servers' tools and the connector
// catalog, then call one — or chain several in one sandboxed program. Always
// offered (also with no MCP configured — that is how the model learns a
// connector exists). `enable_mcp_server` is NOT a member: it rides only when MCP
// is configured (`prepare-tools.ts`).
export const CHAT_INTEGRATIONS_GROUP = [
  "search_mcp_tools",
  "call_mcp_tool",
  "run_mcp_script"
] as const;

// ─── Membership index ─────────────────────────────────────────────────────────

export const CHAT_TOOL_GROUP_MEMBERS: Record<ChatToolGroupId, readonly string[]> = {
  files: CHAT_FILES_GROUP,
  web: CHAT_WEB_GROUP,
  artifacts: CHAT_ARTIFACT_GROUP,
  word: CHAT_DOCUMENT_WORD,
  spreadsheets: CHAT_DOCUMENT_SPREADSHEET,
  presentations: CHAT_DOCUMENT_PRESENTATION,
  office_edits: CHAT_DOCUMENT_EDIT,
  analysis: CHAT_ANALYSIS_GROUP,
  tasks: CHAT_TASK_GROUP,
  code: CHAT_CODE_GROUP,
  integrations: CHAT_INTEGRATIONS_GROUP
};

/** Labels of the catalog groups that name a tool ("PowerPoint" for `create_presentation`), for search. */
export function chatToolGroupLabels(toolName: string): string[] {
  return CHAT_TOOL_GROUP_ORDER.filter((id) => CHAT_TOOL_GROUP_MEMBERS[id].includes(toolName)).map(
    (id) => CHAT_TOOL_GROUP_LABELS[id]
  );
}
