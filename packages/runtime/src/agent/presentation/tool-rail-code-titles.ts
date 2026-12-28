/**
 * Rail titles of the code tools (workspace, shell, git), part of
 * `TOOL_RAIL_TITLES` in `tool-rail-titles.ts`.
 */

import { entry, type ToolRailTitle } from "./tool-rail-selector-titles.js";

export const CODE_RAIL_TITLES: Record<string, ToolRailTitle> = {
  workspace_read: entry("reading", "read", "failed_read", "cancelled_read"),
  read_artifact: entry("reading", "read", "failed_read", "cancelled_read"),
  workspace_pwd: entry("checking_folder", "pwd", "failed_pwd", "cancelled_pwd"),
  workspace_search: entry("searching_project", "grepped", "failed_search", "cancelled_search"),
  workspace_glob: entry("globbing", "globbed", "failed_find_files", "cancelled_find_files"),
  workspace_reduce: entry("reducing", "reduced", "failed_condense", "cancelled_condense"),
  workspace_read_skeleton: entry(
    "reading_outline",
    "read_skeleton",
    "failed_overview",
    "cancelled_overview"
  ),
  workspace_read_symbol: entry("reading_symbol", "read_symbol", "failed_read", "cancelled_read"),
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
  workspace_web_smoke: entry(
    "running_web_smoke",
    "web_smoke",
    "failed_web_smoke",
    "cancelled_web_smoke"
  ),
  workspace_quality_scan: entry(
    "running_quality_scan",
    "quality_scan",
    "failed_quality_scan",
    "cancelled_quality_scan"
  ),
  workspace_perf_scan: entry(
    "running_perf_scan",
    "perf_scan",
    "failed_perf_scan",
    "cancelled_perf_scan"
  ),
  workspace_package_security_check: entry(
    "running_security_check",
    "security_check",
    "failed_security_check",
    "cancelled_security_check"
  ),
  workspace_environment_check: entry(
    "running_environment_check",
    "environment_check",
    "failed_environment_check",
    "cancelled_environment_check"
  ),
  workspace_consistency_check: entry(
    "running_consistency_check",
    "consistency_check",
    "failed_consistency_check",
    "cancelled_consistency_check"
  ),
  workspace_contract_check: entry(
    "checking_contract",
    "contract_check",
    "failed_contract_check",
    "cancelled_contract_check"
  ),
  workspace_integration_check: entry(
    "checking_integration",
    "integration_check",
    "failed_integration_check",
    "cancelled_integration_check"
  ),
  workspace_asset_integration_check: entry(
    "checking_assets",
    "asset_check",
    "failed_asset_check",
    "cancelled_asset_check"
  ),
  workspace_bootstrap_stack: entry(
    "setting_up_project",
    "bootstrap",
    "failed_bootstrap",
    "cancelled_bootstrap"
  ),
  project_map: entry(
    "mapping_project",
    "project_map",
    "failed_project_map",
    "cancelled_project_map"
  ),
  run_analysis: entry("running_analysis", "analysis", "failed_analysis", "cancelled_analysis"),
  debug_program: entry("debugging", "debugged", "failed_debug", "cancelled_debug"),
  shell_start: entry("starting", "background", "couldnt_start_task", "cancelled_start_task"),
  shell_task: entry(
    "running_task",
    "shell_task",
    "couldnt_finish_command",
    "cancelled_finish_command"
  ),
  shell_read: entry(
    "reading_task_output",
    "shell_output",
    "couldnt_read_task_output",
    "cancelled_read_task_output"
  ),
  shell_wait: entry("waiting", "waited", "couldnt_wait_for_task", "cancelled_wait_for_task"),
  shell_kill: entry("stopping_task", "stopped", "couldnt_stop_task", "cancelled_stop_task"),
  shell_list: entry("listing_tasks", "shell_jobs", "couldnt_list_tasks", "cancelled_list_tasks"),
  shell_stdin: entry("sending_input", "shell_input", "couldnt_send_input", "cancelled_send_input"),
  shell_exec: entry("running", "ran", "couldnt_finish_command", "cancelled_finish_command"),
  git_status: entry(
    "checking_changes",
    "git_status",
    "couldnt_check_changes",
    "cancelled_check_changes"
  ),
  git: entry("working_with_git", "git", "failed_git", "cancelled_git"),
  git_diff: entry(
    "looking_at_changes",
    "git_diff",
    "couldnt_look_at_changes",
    "cancelled_look_at_changes"
  ),
  git_commit: entry("committing", "committed", "couldnt_commit", "cancelled_commit"),
  git_branch: entry(
    "managing_branches",
    "git_branch",
    "couldnt_manage_branches",
    "cancelled_manage_branches"
  ),
  git_add: entry("staging", "staged", "couldnt_stage", "cancelled_stage"),
  git_stash: entry("stashing", "stashed", "couldnt_stash", "cancelled_stash"),
  git_log: entry(
    "looking_at_history",
    "git_log",
    "couldnt_look_at_history",
    "cancelled_look_at_history"
  ),
  git_push: entry("pushing", "pushed", "couldnt_push", "cancelled_push"),
  git_worktree: entry(
    "managing_worktree",
    "worktree",
    "couldnt_manage_worktree",
    "cancelled_manage_worktree"
  ),
  git_pr_review: entry(
    "working_on_pull_request",
    "pull_request",
    "couldnt_work_on_pull_request",
    "cancelled_work_on_pull_request"
  )
};
