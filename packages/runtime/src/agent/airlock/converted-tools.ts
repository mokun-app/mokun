import { parseMcpServerId } from "../../tools/mcp-tool-policy.js";

/**
 * Tools that stay in observe (or off) even when the run requests enforce.
 * Everything else — all builtins — is enforceable.
 * MCP-bridged tools (`mcp_*`) are demoted by prefix in resolveToolAirlockMode.
 */
export const AIRLOCK_ENFORCE_EXCLUDED = new Set([
  "request_user_input",
  "request_run_goal"
  // final_answer is synthetic and never registered as a builtin
]);

/**
 * Audit/replay cohort — informational only.
 *
 * Enforcement membership is derived by exclusion in `resolveToolAirlockMode`;
 * this set only feeds the incident corpus and observability counters, so a
 * stale entry here cannot weaken enforcement.
 */
export const AIRLOCK_CONVERTED_TOOLS = new Set([
  // Workspace file I/O
  "workspace_pwd",
  "workspace_ls",
  "workspace_read",
  "workspace_reduce",
  "workspace_read_skeleton",
  "workspace_read_symbol",
  "workspace_find_references",
  "workspace_navigate",
  "workspace_replace_symbol",
  "workspace_rename_symbol",
  "workspace_glob",
  "workspace_search",
  "workspace_create",
  "workspace_append",
  "workspace_replace",
  "workspace_edit_anchored",
  // Verification / scans
  "workspace_consistency_check",
  "workspace_contract_check",
  "workspace_integration_check",
  "workspace_asset_integration_check",
  "workspace_web_smoke",
  "workspace_browser_verify",
  "workspace_perf_scan",
  "workspace_quality_scan",
  "workspace_package_security_check",
  "workspace_verify_project",
  "workspace_bootstrap_stack",
  // Artifacts
  "list_artifacts",
  "read_artifact",
  "get_artifact_craft",
  "create_artifact",
  "create_document",
  "create_spreadsheet",
  "create_whiteboard_artifact",
  "create_presentation",
  "create_inline_widget",
  "update_artifact",
  "patch_artifact",
  "validate_artifact",
  // Shell
  "shell_exec",
  "shell_start",
  "shell_task",
  "shell_wait",
  "shell_stdin",
  "shell_kill",
  "shell_list",
  "shell_read",
  // Git
  "git",
  // Web
  "web_search",
  "web_fetch",
  "web_collect",
  "web_scrape",
  "web_monitor",
  "deep_research",
  "download_file",
  // Memory / knowledge / analysis
  "extract_memory",
  "recall_memories",
  "run_analysis",
  "update_todo_list",
  // Project / planning
  "project_map",
  "workplan",
  "search_project_knowledge",
  "search_docs",
  "list_project_documents",
  "save_project_document",
  "update_project_instructions",
  // Skills / chat
  "load_skill",
  "read_skill_file",
  "synthesize_skill",
  "enable_mcp_server"
]);

/** Optional per-server allowlist for MCP schema enforce (Batch 5). Empty = observe. */
export const AIRLOCK_MCP_ENFORCE_SERVERS = new Set<string>([]);

export function resolveToolAirlockMode(
  toolName: string,
  requested: "off" | "observe" | "enforce"
): "off" | "observe" | "enforce" {
  if (requested !== "enforce") return requested;
  if (AIRLOCK_ENFORCE_EXCLUDED.has(toolName)) return "observe";
  if (toolName.startsWith("mcp_")) {
    const server = parseMcpServerId(toolName) ?? "";
    return AIRLOCK_MCP_ENFORCE_SERVERS.has(server) ? "enforce" : "observe";
  }
  // Enforce by exclusion: a new builtin inherits enforcement instead of having
  // to be remembered onto a list. Opting out is a deliberate edit to
  // AIRLOCK_ENFORCE_EXCLUDED, which is the decision that deserves the friction.
  return "enforce";
}
