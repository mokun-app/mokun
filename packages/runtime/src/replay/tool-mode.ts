import type { ReplayToolMode } from "./types.js";

const FIXTURE_LOCAL_TOOLS = new Set([
  "workspace_pwd",
  "workspace_ls",
  "workspace_read",
  "workspace_glob",
  "workspace_search",
  "workspace_create",
  "workspace_append",
  "workspace_replace"
]);

const PURE_TOOLS = new Set(["workspace_pwd"]);
const FORBIDDEN_LIVE_TOOLS = new Set([
  "request_user_input",
  "request_run_goal",
  "extract_memory",
  "recall_memories",
  "git_apply_patch"
]);

/** Unknown and external tools are captured by default: replay must fail closed. */
export function classifyReplayTool(toolName: string): ReplayToolMode {
  if (PURE_TOOLS.has(toolName)) return "pure";
  if (FIXTURE_LOCAL_TOOLS.has(toolName)) return "fixture_local";
  if (FORBIDDEN_LIVE_TOOLS.has(toolName)) return "forbidden_live";
  return "captured";
}
