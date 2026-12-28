import type { RiskTier } from "../../../permissions/policy-engine.js";
import { getToolEffects, toolCallIsReadOnly } from "../../../tools/tool-effects.js";

/**
 * Risk tier per tool for the permission plane.
 *
 * Content writes are "low" by design: the checkpoint plane snapshots every
 * pre-image, so /rewind — not a prompt — is the safety net for an edit. The
 * invariant that matters is *completeness*: every write-capable tool must
 * appear here, because an unlisted tool silently defaults to "low". That
 * default is fine as a decision and dangerous as an oversight, so
 * `tool-effects.test.ts` pins the two lists against each other.
 *
 * Graded "SafetyLevel 1–10" *ideas* map onto existing
 * Mokun enums (do **not** mint a third risk enum on the wire):
 *
 * | TokenRing-ish band | Mokun |
 * |--------------------|--------|
 * | 1–3 (routine reads / checkpointed edits, deletes, moves) | `RiskTier: low` → allow |
 * | 4–6 (shell, network landing) | `medium` → ask |
 * | 7–8 (policy high) | explicit `deny` rule / plan mode — not a risk tier |
 * | 9–10 secret|destructive | `ShellSafetyLevel` in `shell-safety-policy.ts`; never "always allow" |
 */
/** Default risk for tools missing from {@link DEFAULT_TOOL_RISK_MAP}: medium (ask), not low (allow). */
export const DEFAULT_TOOL_RISK_MAP: Record<string, RiskTier> = {
  shell_exec: "medium",
  shell_start: "medium",
  shell_task: "medium",
  // Control actions run no code and write no file: the canonical
  // shell_task {action:"wait"/"kill"} frontdoor resolves them read-only to
  // low; the legacy spellings must agree rather than sit a tier higher.
  shell_wait: "low",
  shell_stdin: "medium",
  shell_kill: "low",
  workspace_replace: "low",
  workspace_create: "low",
  workspace_edit_anchored: "low",
  workspace_replace_symbol: "low",
  workspace_rename_symbol: "low",
  notebook_edit: "low",
  workspace_append: "low",
  // Delete and move relocate the object into the run's trash (any size, any
  // kind, tracked by path — git status and .gitignore play no part), so
  // /rewind restores them: low like an edit. A target the checkpoint plane
  // cannot cover is refused by the write plane, not deleted; outside the
  // workspace the path-boundary plane asks. `writeReviewMode` "risky" and
  // "all" ask for them again. Revert only restores bytes this submit wrote
  // itself, unchanged since.
  workspace_delete: "low",
  workspace_move: "low",
  workspace_revert: "low",
  // Deliverable authoring. "low" like the source-file writers: these create or
  // update a document the user asked for, they are checkpointed, and prompting
  // for every page would make the artifact flow unusable. `download_file`
  // lands bytes in-workspace (handler fail-closes on escape) — same class as
  // web_fetch plus a workspace write, not a click-prompt per font/image.
  artifact: "low",
  create_artifact: "low",
  update_artifact: "low",
  patch_artifact: "low",
  create_whiteboard_artifact: "low",
  create_document: "low",
  create_spreadsheet: "low",
  create_presentation: "low",
  edit_document: "low",
  save_project_document: "low",
  // Installs a skill every future chat can load: persists model-written instructions
  // like update_project_instructions, so the same tier.
  synthesize_skill: "medium",
  web_collect: "low",
  web_scrape: "low",
  web_monitor: "low",
  download_file: "low",
  // Low like the other scaffolders; "all" write review asks for it (its list and
  // status actions resolve read-only and never ask), the deliverable writers above stay without a question.
  workspace_bootstrap_stack: "low",
  // Network / browser tools that do not land bytes as a deliverable write.
  // Listed explicitly so "default low" is a decision, not an oversight
  web_search: "low",
  web_fetch: "low",
  deep_research: "low",
  workspace_web_smoke: "low",
  workspace_browser_verify: "low",
  // Loads a set-up connector's schemas into the chat; connecting one asks by itself,
  // and every tool call it brings asks on its own.
  enable_mcp_server: "low",
  search_mcp_tools: "low",
  // Admitted calls run as their inner `mcp_*` tool (its own ask); the wrapper
  // only answers reasons and the connector consent, which asks by itself.
  call_mcp_tool: "low",
  // Every call the program makes runs as its inner `mcp_*` tool (its own ask).
  run_mcp_script: "low",
  // Read-only workspace / inspection tools — explicit "low" (fail-closed default is medium).
  workspace_pwd: "low",
  workspace_ls: "low",
  workspace_read: "low",
  workspace_reduce: "low",
  workspace_read_skeleton: "low",
  workspace_read_symbol: "low",
  workspace_glob: "low",
  workspace_search: "low",
  workspace_find_references: "low",
  workspace_navigate: "low",
  workspace_search_structural: "low",
  scip_index_workspace: "low",
  workspace_consistency_check: "low",
  workspace_contract_check: "low",
  workspace_integration_check: "low",
  workspace_asset_integration_check: "low",
  workspace_perf_scan: "low",
  workspace_quality_scan: "low",
  workspace_package_security_check: "low",
  workspace_environment_check: "low",
  workspace_verify_project: "low",
  list_artifacts: "low",
  read_artifact: "low",
  get_artifact_craft: "low",
  validate_artifact: "low",
  shell_read: "low",
  shell_list: "low",
  git: "medium",
  extract_memory: "low",
  recall_memories: "low",
  search_project_knowledge: "low",
  search_docs: "low",
  list_project_chats: "low",
  read_project_chat: "low",
  list_project_documents: "low",
  // Standing instructions every future chat of the project loads: a page, file or
  // other session that talked the model into writing them persists its text, so
  // the user answers for the write.
  update_project_instructions: "medium",
  project_map: "low",
  workplan: "low",
  update_todo_list: "low",
  request_user_input: "low",
  request_run_goal: "low",
  session: "low",
  list_sessions: "low",
  read_session: "low",
  // The receiving conversation runs under its own permission rules.
  send_session_message: "low",
  read_terminal: "low",
  mark_chapter: "low",
  suggest_side_task: "low",
  draft_email: "low",
  suggest_followups: "low",
  show_places: "low",
  // Reads (snapshot, text, screenshot) resolve to "low" per call; clicks and typing act on a site.
  browser: "medium",
  create_inline_widget: "low",
  load_skill: "low",
  read_skill_file: "low",
  mokun_app_status: "low",
  run_analysis: "low",
  // Inside the sandbox like run_analysis; a start that leaves it asks by itself
  // (`debugOwedAsk`).
  debug_program: "low"
};

/**
 * Risk for ONE call. The `git` selector frontdoor carries its static tier
 * for the mutating actions, but a call its TOOL_EFFECTS row resolves as a pure
 * read (`status/diff/log`, `pr_review fetch_comments`, …) is "low" like every
 * other read tool — the user's consent is asked for commits and pushes, not for
 * looking. Rows without per-call resolution answer from the map unchanged.
 */
export function resolveToolCallRisk(
  toolName: string,
  argumentsJson: string | undefined,
  riskMap: Record<string, RiskTier>
): RiskTier | undefined {
  const base = riskMap[toolName];
  if (base === undefined || base === "low") return base;
  if (!getToolEffects(toolName)?.resolveCall) return base;
  return toolCallIsReadOnly(toolName, argumentsJson ?? "") ? "low" : base;
}

/** Removing or relocating a file: what "risky" write review asks for. */
const RISKY_WRITE_TOOLS = ["workspace_delete", "workspace_move"];

const WRITE_TOOLS_FOR_REVIEW = new Set([
  "workspace_replace",
  "workspace_create",
  "workspace_edit_anchored",
  "workspace_replace_symbol",
  "workspace_rename_symbol",
  "notebook_edit",
  "workspace_append",
  ...RISKY_WRITE_TOOLS,
  "edit_document",
  "workspace_bootstrap_stack"
]);

/**
 * Apply writeReviewMode on top of DEFAULT_TOOL_RISK_MAP.
 * - off: leave map as-is
 * - risky: delete and move ask too
 * - all: elevate content writes to medium so the permission plane asks
 */
export function resolveToolRiskMapForWriteReview(
  mode: "off" | "risky" | "all" | undefined
): Record<string, RiskTier> {
  if (mode !== "all" && mode !== "risky") return { ...DEFAULT_TOOL_RISK_MAP };
  const next = { ...DEFAULT_TOOL_RISK_MAP };
  for (const name of mode === "all" ? WRITE_TOOLS_FOR_REVIEW : RISKY_WRITE_TOOLS) {
    next[name] = "medium";
  }
  return next;
}
