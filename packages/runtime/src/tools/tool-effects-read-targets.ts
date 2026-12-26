/**
 * Which files a read-only builtin reads: the argument keys that name them, how
 * its output carries their content, and when two reads are the same read.
 */

import { parseDocumentRef } from "../utils/document-ref.js";
import { resolveEffectiveArtifactToolName } from "./artifact/artifact-actions.js";
import { extractWritePathsFromArgs } from "./tool-effects.js";

/**
 * Argument keys through which a read-only builtin names the file it reads (a
 * string, or a list of strings) — the read-side twin of `pathArguments`.
 * Search, glob and listing tools name scopes, not a file, and carry no row.
 */
export const READ_TARGET_ARGUMENTS: Readonly<Record<string, readonly string[]>> = {
  workspace_read: ["path", "paths"],
  workspace_reduce: ["path"],
  workspace_read_skeleton: ["paths"],
  workspace_read_symbol: ["path"],
  read_artifact: ["path"],
  validate_artifact: ["path"]
};

/**
 * Argument keys whose files a call's output carries the content of — what the
 * provenance ledger re-enters as untrusted when one of them is tainted or
 * foreign. The read targets above, plus a program's declared inputs and the
 * `file#anchor` address of a document read.
 */
export const CONTENT_READ_ARGUMENTS: Readonly<Record<string, readonly string[]>> = {
  ...READ_TARGET_ARGUMENTS,
  workspace_read: ["path", "paths", "ref"],
  run_analysis: ["path", "file", "paths", "files", "inputs", "read"],
  workspace_browser_verify: ["html_path"],
  workspace_web_smoke: ["html_path"]
};

/**
 * Read-only tools that search: their result lists the files that matched
 * (`path:line`, a file link, a ref), so the files a call read are the listed
 * ones, not an argument.
 */
export const FILE_LISTING_READ_TOOLS: ReadonlySet<string> = new Set([
  "workspace_search",
  "workspace_search_structural",
  "workspace_find_references",
  "workspace_navigate",
  "search_project_knowledge"
]);

/**
 * Read-only builtins whose output carries no content of a workspace file, by
 * reason. With {@link CONTENT_READ_ARGUMENTS} and {@link FILE_LISTING_READ_TOOLS}
 * every read-only builtin is classified (`tool-effects-read-only.test.ts`), so a
 * new reader cannot skip the provenance re-entry unnoticed.
 */
const READ_ONLY_WITHOUT_FILE_CONTENT_BY_REASON: Readonly<Record<string, readonly string[]>> = {
  "names or metadata only, no file text": [
    "workspace_pwd",
    "workspace_ls",
    "workspace_glob",
    "list_project_documents",
    "list_artifacts",
    "list_project_chats",
    "list_sessions",
    "shell_list",
    "search_mcp_tools"
  ],
  "verdicts and findings of a check, not file text": [
    "workspace_consistency_check",
    "workspace_contract_check",
    "workspace_integration_check",
    "workspace_asset_integration_check",
    "workspace_perf_scan",
    "workspace_quality_scan",
    "workspace_verify_project",
    "workspace_environment_check",
    "workspace_package_security_check",
    "scip_index_workspace"
  ],
  "harness or session state, not file text": [
    "project_map",
    "workplan",
    "update_todo_list",
    "request_user_input",
    "request_run_goal",
    "mark_chapter",
    "suggest_side_task",
    "draft_email",
    "show_places",
    "create_inline_widget",
    "load_skill",
    "mokun_app_status",
    "get_artifact_craft",
    "extract_memory",
    "shell_kill"
  ],
  "task output, judged from the command the task records": ["shell_read", "shell_wait"],
  "untrusted or own-plane origin by the tool itself": [
    "recall_memories",
    "search_docs",
    "web_search",
    "web_scrape",
    "deep_research",
    "read_project_chat",
    "read_session",
    "read_terminal"
  ]
};

/**
 * Read-only builtins that sweep the workspace without naming a path: file
 * listings, the project map and the checks whose findings cite files. A `Read` rule judges them by
 * what their result lists; the rest of the no-content readers (harness and
 * session state, task output, web) never touch a workspace file, so a pathless
 * call of them has no file subject.
 */
export const WORKSPACE_SWEEP_READ_TOOLS: ReadonlySet<string> = new Set([
  "workspace_ls",
  "workspace_glob",
  "project_map",
  ...READ_ONLY_WITHOUT_FILE_CONTENT_BY_REASON["verdicts and findings of a check, not file text"]!
]);

export const READ_ONLY_WITHOUT_FILE_CONTENT: ReadonlySet<string> = new Set(
  Object.values(READ_ONLY_WITHOUT_FILE_CONTENT_BY_REASON).flat()
);

/**
 * Arguments that narrow WHICH part of the targets a read returns. Two reads of
 * one file with different windows cover different bytes, so they are different
 * reads — for the history dedup and the cycle guard alike.
 */
export const READ_WINDOW_ARGUMENTS: Readonly<Record<string, readonly string[]>> = {
  workspace_read: [
    "ref",
    "offset",
    "limit",
    "mode",
    "anchor_line",
    "pages",
    "slides",
    "sheets",
    "archive_entry",
    "view",
    "max_chars"
  ]
};

/**
 * What a read covers: its normalized targets (`path`, `paths`) plus the window
 * arguments it passed. Equal identity = same bytes asked for; undefined when
 * the tool is not a read or names no target.
 */
export function readIdentity(toolName: string, args: Record<string, unknown>): string | undefined {
  const handler = resolveEffectiveArtifactToolName(toolName, args);
  const targets = new Set<string>();
  for (const key of READ_TARGET_ARGUMENTS[handler] ?? []) {
    const value = args[key];
    for (const candidate of Array.isArray(value) ? value : [value]) {
      if (typeof candidate !== "string") continue;
      const target = candidate.trim().replace(/\\/g, "/");
      if (target) targets.add(target);
    }
  }
  if (targets.size === 0) return undefined;
  const window = (READ_WINDOW_ARGUMENTS[handler] ?? [])
    .filter((key) => args[key] !== undefined && args[key] !== null)
    .map((key) => [key, args[key]]);
  return JSON.stringify([[...targets].sort(), window]);
}

/** The file of a document address (`Report.pdf#p=4` reads `Report.pdf`). */
function readTargetFile(value: string): string {
  return parseDocumentRef(value).file;
}

function filesNamedByKeys(keys: readonly string[], args: Record<string, unknown>): string[] {
  const paths: string[] = [];
  for (const key of keys) {
    const value = args[key];
    for (const candidate of Array.isArray(value) ? value : [value]) {
      if (typeof candidate !== "string") continue;
      const file = readTargetFile(candidate);
      if (file) paths.push(file);
    }
  }
  return [...new Set(paths)];
}

/** Files a read-only builtin names in its arguments (deduplicated, call order). */
export function extractReadPathsFromArgs(
  toolName: string,
  args: Record<string, unknown>
): string[] {
  return filesNamedByKeys(
    READ_TARGET_ARGUMENTS[resolveEffectiveArtifactToolName(toolName, args)] ?? [],
    args
  );
}

/** Files whose content a call's output carries, from its arguments. */
export function extractContentReadPaths(toolName: string, args: Record<string, unknown>): string[] {
  return filesNamedByKeys(
    CONTENT_READ_ARGUMENTS[resolveEffectiveArtifactToolName(toolName, args)] ?? [],
    args
  );
}

/** Files a call reads or writes by name — the write registry's subjects, else the read declaration's. */
export function extractCallTargetPaths(toolName: string, args: Record<string, unknown>): string[] {
  const written = extractWritePathsFromArgs(toolName, args);
  return written.length > 0 ? written : extractReadPathsFromArgs(toolName, args);
}
