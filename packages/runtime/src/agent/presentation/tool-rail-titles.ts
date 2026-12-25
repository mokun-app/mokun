/**
 * Short Cursor-style rail titles — one table, not a second prose switch.
 *
 * Maps each tool to its step-title keys; the words live in the display
 * catalog (`display-catalog/step-titles-*.ts`, one table per UI language).
 * Prose activity lines stay in `formatToolLabel`. Icons stay in
 * `resolveToolPresentationIcon`. Add a rail title here (or a special case in
 * `TOOL_SELECTOR_TITLES` for tools whose title depends on a selector
 * argument) — never a third label table.
 */

import type { StepTitleKey } from "../../display-catalog/step-titles-en.js";
import { entry, TOOL_SELECTOR_TITLES, type ToolRailTitle } from "./tool-rail-selector-titles.js";
import type { DisplayPhrase, PresentationPhase } from "../../contracts/presentation-types.js";

/** Static / phase-aware titles for tools without arg-dependent naming. */
export const TOOL_RAIL_TITLES: Record<string, ToolRailTitle> = {
  workspace_read: entry(undefined, "read", "failed_read", "cancelled_read"),
  read_artifact: entry(undefined, "read", "failed_read", "cancelled_read"),
  workspace_pwd: entry(undefined, "pwd", "failed_pwd", "cancelled_pwd"),
  workspace_search: entry(undefined, "grepped", "failed_search", "cancelled_search"),
  workspace_glob: entry("globbing", "globbed", "failed_find_files", "cancelled_find_files"),
  workspace_reduce: entry("reducing", "reduced", "failed_condense", "cancelled_condense"),
  workspace_read_skeleton: entry(
    undefined,
    "read_skeleton",
    "failed_overview",
    "cancelled_overview"
  ),
  workspace_read_symbol: entry(undefined, "read_symbol", "failed_read", "cancelled_read"),
  workspace_find_references: entry(
    "finding_references",
    "found_references",
    "failed_find_references",
    "cancelled_find_references"
  ),
  workspace_navigate: entry(
    "navigating_code",
    "navigated_code",
    "failed_navigate_code",
    "cancelled_navigate_code"
  ),
  workspace_search_structural: entry(
    "matching_structure",
    "matched_structure",
    "failed_match_structure",
    "cancelled_match_structure"
  ),
  scip_index_workspace: entry(
    "building_code_index",
    "built_code_index",
    "failed_code_index",
    "cancelled_code_index"
  ),
  workspace_rename_symbol: entry(
    "renaming",
    "renamed_symbol",
    "failed_rename_symbol",
    "cancelled_rename_symbol"
  ),
  workspace_delete: entry("deleting", "deleted", "delete", "cancelled_delete"),
  workspace_revert: entry("reverting", "reverted", "revert", "cancelled_revert"),
  workspace_move: entry("moving", "moved", "move", "cancelled_move"),
  workspace_create: entry("creating", "created", "create", "cancelled_create"),
  workspace_write: entry("editing", "edited", "edit", "cancelled_edit"),
  workspace_edit: entry("editing", "edited", "edit", "cancelled_edit"),
  workspace_edit_anchored: entry("editing", "edited", "edit", "cancelled_edit"),
  workspace_replace: entry("editing", "edited", "edit", "cancelled_edit"),
  workspace_replace_symbol: entry("editing", "edited", "edit", "cancelled_edit"),
  workspace_append: entry("editing", "edited", "edit", "cancelled_edit"),
  notebook_edit: entry(
    "editing_notebook",
    "edited_notebook",
    "notebook_edit",
    "cancelled_notebook_edit"
  ),
  workspace_ls: entry("listing", "listed", "failed_list_files", "cancelled_list_files"),
  workspace_verify_project: entry(
    "verifying",
    "verified_project",
    "failed_verify_project",
    "cancelled_verify_project"
  ),
  workspace_browser_verify: entry(
    "checking_browser",
    "checked_browser",
    "failed_check_browser",
    "cancelled_check_browser"
  ),
  workspace_web_smoke: entry(undefined, "web_smoke", "failed_web_smoke", "cancelled_web_smoke"),
  workspace_quality_scan: entry(
    undefined,
    "quality_scan",
    "failed_quality_scan",
    "cancelled_quality_scan"
  ),
  workspace_perf_scan: entry(undefined, "perf_scan", "failed_perf_scan", "cancelled_perf_scan"),
  workspace_package_security_check: entry(
    undefined,
    "security_check",
    "failed_security_check",
    "cancelled_security_check"
  ),
  workspace_environment_check: entry(
    undefined,
    "environment_check",
    "failed_environment_check",
    "cancelled_environment_check"
  ),
  workspace_consistency_check: entry(
    undefined,
    "consistency_check",
    "failed_consistency_check",
    "cancelled_consistency_check"
  ),
  workspace_contract_check: entry(
    undefined,
    "contract_check",
    "failed_contract_check",
    "cancelled_contract_check"
  ),
  workspace_integration_check: entry(
    undefined,
    "integration_check",
    "failed_integration_check",
    "cancelled_integration_check"
  ),
  workspace_asset_integration_check: entry(
    undefined,
    "asset_check",
    "failed_asset_check",
    "cancelled_asset_check"
  ),
  workspace_bootstrap_stack: entry(
    undefined,
    "bootstrap",
    "failed_bootstrap",
    "cancelled_bootstrap"
  ),
  project_map: entry(undefined, "project_map", "failed_project_map", "cancelled_project_map"),
  run_analysis: entry(undefined, "analysis", "failed_analysis", "cancelled_analysis"),
  shell_start: entry("starting", "background", "couldnt_start_task", "cancelled_start_task"),
  shell_task: entry(undefined, "shell_task", "couldnt_finish_command", "cancelled_finish_command"),
  shell_read: entry(
    undefined,
    "shell_output",
    "couldnt_read_task_output",
    "cancelled_read_task_output"
  ),
  shell_wait: entry("waiting", "waited", "couldnt_wait_for_task", "cancelled_wait_for_task"),
  shell_kill: entry(undefined, "stopped", "couldnt_stop_task", "cancelled_stop_task"),
  shell_list: entry(undefined, "shell_jobs", "couldnt_list_tasks", "cancelled_list_tasks"),
  shell_stdin: entry(undefined, "shell_input", "couldnt_send_input", "cancelled_send_input"),
  shell_exec: entry("running", "ran", "couldnt_finish_command", "cancelled_finish_command"),
  git_status: entry(undefined, "git_status", "couldnt_check_changes", "cancelled_check_changes"),
  git: entry(undefined, "git", "failed_git", "cancelled_git"),
  git_diff: entry(undefined, "git_diff", "couldnt_look_at_changes", "cancelled_look_at_changes"),
  git_commit: entry("committing", "committed", "couldnt_commit", "cancelled_commit"),
  git_branch: entry(
    undefined,
    "git_branch",
    "couldnt_manage_branches",
    "cancelled_manage_branches"
  ),
  git_add: entry("staging", "staged", "couldnt_stage", "cancelled_stage"),
  git_stash: entry("stashing", "stashed", "couldnt_stash", "cancelled_stash"),
  git_log: entry(undefined, "git_log", "couldnt_look_at_history", "cancelled_look_at_history"),
  git_push: entry("pushing", "pushed", "couldnt_push", "cancelled_push"),
  git_worktree: entry(
    undefined,
    "worktree",
    "couldnt_manage_worktree",
    "cancelled_manage_worktree"
  ),
  git_pr_review: entry(
    "working_on_pull_request",
    "pull_request",
    "couldnt_work_on_pull_request",
    "cancelled_work_on_pull_request"
  ),
  web_search: entry("searching_web", "searched_web", "failed_web_search", "cancelled_web_search"),
  deep_research: entry(
    "researching",
    "deep_research",
    "failed_deep_research",
    "cancelled_deep_research"
  ),
  web_fetch: entry("fetching_page", "fetched_page", "failed_web_fetch", "cancelled_web_fetch"),
  web_collect: entry(
    "collecting_pages",
    "collected_pages",
    "couldnt_collect_pages",
    "cancelled_collect_pages"
  ),
  web_scrape: entry(
    "scraping_page",
    "scraped_page",
    "couldnt_scrape_page",
    "cancelled_scrape_page"
  ),
  web_monitor: entry(
    "checking_page",
    "page_snapshot",
    "failed_web_monitor",
    "cancelled_web_monitor"
  ),
  download_file: entry("downloading", "downloaded", "failed_download", "cancelled_download"),
  enable_mcp_server: entry(
    "enabling_mcp",
    "enable_mcp",
    "failed_enable_mcp",
    "cancelled_enable_mcp"
  ),
  search_mcp_tools: entry(
    "searching_integrations",
    "integration_search",
    "failed_search_integrations",
    "cancelled_search_integrations"
  ),
  call_mcp_tool: entry(undefined, "integration", "failed_integration", "cancelled_integration"),
  run_mcp_script: entry(undefined, "integration", "failed_integration", "cancelled_integration"),
  create_document: entry(undefined, "created_word_doc", "failed_word_doc", "cancelled_word_doc"),
  create_spreadsheet: entry(
    undefined,
    "created_workbook",
    "failed_excel_workbook",
    "cancelled_excel_workbook"
  ),
  create_presentation: entry(
    undefined,
    "created_presentation",
    "failed_presentation",
    "cancelled_presentation"
  ),
  create_whiteboard_artifact: entry(
    undefined,
    "created_board",
    "failed_whiteboard",
    "cancelled_whiteboard"
  ),
  create_artifact: entry(undefined, "created_file", "failed_artifact", "cancelled_artifact"),
  update_artifact: entry(
    undefined,
    "updated_artifact",
    "failed_update_artifact",
    "cancelled_update_artifact"
  ),
  patch_artifact: entry(
    undefined,
    "patched_artifact",
    "failed_update_artifact",
    "cancelled_update_artifact"
  ),
  validate_artifact: entry(
    undefined,
    "validated_artifact",
    "failed_validate_artifact",
    "cancelled_validate_artifact"
  ),
  list_artifacts: entry(
    undefined,
    "listed_artifacts",
    "failed_list_artifacts",
    "cancelled_list_artifacts"
  ),
  get_artifact_craft: entry(
    undefined,
    "craft_guide",
    "failed_craft_guide",
    "cancelled_craft_guide"
  ),
  // A stored step of a retired tool; never offered.
  image_playground_generate: entry(
    "generating_image",
    "generated_image",
    "failed_generate_image",
    "cancelled_generate_image"
  ),
  search_project_knowledge: entry(
    "searching_knowledge",
    "searched_knowledge",
    "failed_search_knowledge",
    "cancelled_search_knowledge"
  ),
  search_docs: entry(
    "searching_docs",
    "searched_docs",
    "failed_search_docs",
    "cancelled_search_docs"
  ),
  list_project_chats: entry(
    "listing_chats",
    "listed_chats",
    "failed_list_chats",
    "cancelled_list_chats"
  ),
  read_project_chat: entry("reading_chat", "read_chat", "failed_read_chat", "cancelled_read_chat"),
  list_sessions: entry(
    "listing_sessions",
    "listed_sessions",
    "failed_list_chats",
    "cancelled_list_chats"
  ),
  read_session: entry("reading_chat", "read_chat", "failed_read_chat", "cancelled_read_chat"),
  send_session_message: entry(
    "messaging_session",
    "messaged_session",
    "failed_message_chat",
    "cancelled_message_chat"
  ),
  session: entry(
    "listing_sessions",
    "listed_sessions",
    "failed_list_chats",
    "cancelled_list_chats"
  ),
  read_terminal: entry(
    "reading_terminal",
    "read_terminal",
    "failed_read_terminal",
    "cancelled_read_terminal"
  ),
  mark_chapter: entry(undefined, "chapter", "failed_chapter", "cancelled_chapter"),
  suggest_side_task: entry(
    "suggesting_task",
    "suggested_task",
    "failed_suggest_task",
    "cancelled_suggest_task"
  ),
  draft_email: entry(
    "drafting_email",
    "drafted_email",
    "failed_draft_email",
    "cancelled_draft_email"
  ),
  suggest_followups: entry(
    "suggesting_followups",
    "suggested_followups",
    "failed_suggest_followups",
    "cancelled_suggest_followups"
  ),
  show_places: entry(
    "showing_places",
    "shown_places",
    "failed_show_places",
    "cancelled_show_places"
  ),
  browser: entry(undefined, "browser", "failed_browser", "cancelled_browser"),
  create_inline_widget: entry(
    "rendered_widget",
    "rendered_widget",
    "failed_widget",
    "cancelled_widget"
  ),
  list_project_documents: entry(
    undefined,
    "listed_docs",
    "failed_list_docs",
    "cancelled_list_docs"
  ),
  save_project_document: entry(undefined, "saved_doc", "failed_save_doc", "cancelled_save_doc"),
  update_project_instructions: entry(
    undefined,
    "updated_instructions",
    "failed_update_instructions",
    "cancelled_update_instructions"
  ),
  recall_memories: entry(
    "recalling",
    "recalled_memory",
    "failed_recall_memory",
    "cancelled_recall_memory"
  ),
  extract_memory: entry(
    "saving_memory",
    "saved_memory",
    "failed_save_memory",
    "cancelled_save_memory"
  ),
  load_skill: entry(undefined, "loaded_skill", "failed_load_skill", "cancelled_load_skill"),
  read_skill_file: entry(undefined, "read_skill", "failed_read_skill", "cancelled_read_skill"),
  mokun_app_status: entry(
    undefined,
    "checked_app_status",
    "failed_app_status",
    "cancelled_app_status"
  ),
  synthesize_skill: entry(
    undefined,
    "synthesized_skill",
    "failed_synthesize_skill",
    "cancelled_synthesize_skill"
  ),
  spawn_subagent: entry("spawning", "sub_agent", "failed_sub_agent", "cancelled_sub_agent"),
  subagent_task: entry("sub_agent", "sub_agent", "failed_sub_agent", "cancelled_sub_agent"),
  update_todo_list: entry(undefined, "todos", "failed_todos", "cancelled_todos"),
  workplan: entry(undefined, "workplan", "failed_workplan", "cancelled_workplan"),
  request_user_input: entry(
    "waiting_for_your_answer",
    "asked_you",
    "failed_ask_user",
    "cancelled_ask_user"
  ),
  request_run_goal: entry(undefined, "switched_run_goal", "failed_run_goal", "cancelled_run_goal")
};

export type RailOutcome = "running" | "done" | "failed" | "cancelled";

/** A tool result flagged as an error is a failed step whatever phase carried it. */
export function railOutcome(phase: PresentationPhase, isError?: boolean): RailOutcome {
  if (phase === "cancelled") return "cancelled";
  if (phase === "failed" || isError === true) return "failed";
  return phase === "running" || phase === "pending" ? "running" : "done";
}

function lookupRailTitle(
  toolName: string,
  args: Record<string, unknown> | undefined
): ToolRailTitle | undefined {
  const name = toolName.toLowerCase();
  const selectors = args ? TOOL_SELECTOR_TITLES[name] : undefined;
  const selected = selectors?.select(args!);
  if (selectors && selected && Object.hasOwn(selectors.titles, selected)) {
    return selectors.titles[selected];
  }
  return TOOL_RAIL_TITLES[name];
}

/** The title key for a running or finished step; a stopped one is `stoppedStepTitle`'s. */
export function resolveRailTitle(
  toolName: string,
  phase: PresentationPhase,
  args?: Record<string, unknown>,
  isError?: boolean
): StepTitleKey | undefined {
  const meta = lookupRailTitle(toolName, args);
  if (!meta) return undefined;
  const outcome = railOutcome(phase, isError);
  if (outcome === "failed") return meta.failed;
  if (outcome === "cancelled") return meta.cancelled;
  return outcome === "running" ? (meta.running ?? meta.done) : meta.done;
}

/**
 * The title of a step that did not finish: the tool's own failed or cancelled
 * title, else a neutral step title. Never the done form, which claims success,
 * and never a wrapper over the running form, which is a conjugated verb in
 * some languages; the target stays in the summary line.
 */
export function stoppedStepTitle(
  toolName: string,
  outcome: "failed" | "cancelled",
  args: Record<string, unknown> | undefined
): DisplayPhrase {
  const meta = lookupRailTitle(toolName, args);
  if (outcome === "failed") return { key: meta?.failed ?? "step_failed" };
  return { key: meta?.cancelled ?? "step_cancelled" };
}

/** `title.*` are the wrapper phrases of turns stored before stopped steps had their own titles. */
const STOPPED_TITLE_KEYS: ReadonlySet<string> = new Set([
  "title.not_worked",
  "title.stopped",
  "step_failed",
  "step_cancelled",
  ...[
    ...Object.values(TOOL_RAIL_TITLES),
    ...Object.values(TOOL_SELECTOR_TITLES).flatMap((s) => Object.values(s.titles))
  ].flatMap((meta) => [meta.failed, meta.cancelled])
]);

/** Whether a title already says the step failed or was stopped. */
export function isStoppedTitle(title: DisplayPhrase): boolean {
  return STOPPED_TITLE_KEYS.has(title.key);
}

export { TOOL_SELECTOR_TITLES, type ToolRailTitle };
