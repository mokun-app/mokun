/**
 * Which arguments of a call the permission plane reads as filesystem paths:
 * external reads, per-tool path keys and undeclared path-looking values.
 */

import { resolveEffectiveArtifactToolName } from "./artifact/artifact-actions.js";
import { resolveToolCallEffects } from "./tool-effects.js";
import { READ_TARGET_ARGUMENTS } from "./tool-effects-read-targets.js";

/**
 * Argument keys through which a read-only builtin may name a file or folder
 * outside the workspace — the read-side twin of `ToolEffectSpec.externalReadArguments`
 * (read tools carry no effect row). The path-boundary plane asks the user
 * before such a call runs; `external-read-approval.ts` carries the answer to
 * the handler.
 */
export const EXTERNAL_READ_ARGUMENTS: Readonly<Record<string, readonly string[]>> = {
  workspace_read: ["path", "paths"],
  workspace_read_skeleton: ["paths"],
  workspace_read_symbol: ["path"],
  workspace_reduce: ["path"],
  workspace_ls: ["path"],
  workspace_glob: ["path"],
  workspace_search: ["path"]
};

/**
 * Argument keys every call's permission facts read paths from, whatever the tool.
 */
const GENERIC_PERMISSION_PATH_KEYS: readonly string[] = [
  "path",
  "file",
  "from",
  "to",
  "target",
  "paths",
  "files"
];

/**
 * Path-bearing arguments a tool has beyond the generic keys and its effect row
 * (write subjects, write scopes, external reads): the working folder of a shell,
 * the page file of a smoke run, an image to edit, a notes file, an analysis'
 * inputs and output. `tool-effects-read-only.test.ts` fails a builtin schema whose
 * path-named property is in none of these declarations.
 */
export const TOOL_PERMISSION_PATH_ARGUMENTS: Readonly<Record<string, readonly string[]>> = {
  shell_exec: ["working_directory"],
  shell_start: ["working_directory"],
  workspace_web_smoke: ["html_path"],
  workspace_browser_verify: ["html_path", "compare_to"],
  web_fetch: ["notes_path"],
  run_analysis: ["inputs", "output_file", "script"],
  git: ["commits"],
  debug_program: ["program", "working_directory", "breakpoints"],
  // `file#anchor`: canonicalization lifts the file part into `path`.
  workspace_read: ["ref"],
  // An Office template is a file the call reads its styles from.
  create_document: ["template"],
  create_spreadsheet: ["template"],
  create_presentation: ["template"]
};

/**
 * Path-NAMED properties that hold something else (a session id, an e-mail
 * address, a selector object, a scope word, cell text). Declared so the
 * schema ratchet knows they were looked at, not forgotten.
 */
export const PATH_NAMED_NON_PATH_ARGUMENTS: Readonly<Record<string, readonly string[]>> = {
  send_session_message: ["to"],
  session: ["to"],
  draft_email: ["to"],
  browser: ["to", "target"],
  read_skill_file: ["to"],
  notebook_edit: ["source"],
  workspace_revert: ["scope"],
  workplan: ["scope"],
  search_project_knowledge: ["scope"],
  workspace_navigate: ["scope"],
  // An artifact template is a category name (dashboard, report, ...).
  artifact: ["template"],
  create_artifact: ["template"],
  update_artifact: ["template"],
  web_search: ["similar_to"],
  deep_research: ["similar_to"]
};

/** Keys whose value is a command line, a URL or shell input: other facts carry them. */
const FACT_ARGUMENT_KEYS: ReadonlySet<string> = new Set(["command", "url", "input"]);

/** A string that names a place on disk: absolute, home, `./`, `../`, a drive or a UNC share. */
function looksLikeFilesystemPath(value: string): boolean {
  if (value.length === 0 || value.length > 1024 || /[\r\n]/u.test(value)) return false;
  return /^(?:\/|~[\\/]|\.{1,2}[\\/]|[A-Za-z]:[\\/]|\\\\)/u.test(value.trim());
}

/** Every top-level argument key the permission facts read paths from for this call. */
export function permissionPathArgumentKeys(
  toolName: string,
  args: Record<string, unknown>
): ReadonlySet<string> {
  const effects = resolveToolCallEffects(toolName, args);
  const handler = resolveEffectiveArtifactToolName(toolName, args);
  return new Set([
    ...GENERIC_PERMISSION_PATH_KEYS,
    ...(TOOL_PERMISSION_PATH_ARGUMENTS[toolName] ?? []),
    ...(READ_TARGET_ARGUMENTS[handler] ?? []),
    ...(EXTERNAL_READ_ARGUMENTS[toolName] ?? []),
    ...(effects?.externalReadArguments ?? []),
    ...(effects?.writeScopeArguments ?? []),
    ...(effects?.pathArguments.map((spec) => spec.key) ?? []),
    ...(PATH_NAMED_NON_PATH_ARGUMENTS[handler] ?? [])
  ]);
}

/**
 * Argument values that look like a filesystem path under a key nobody declared
 * as path-bearing. The permission plane judges them like paths (a path rule
 * must cover them too) and never lets an allow rule pass the call silently.
 */
export function undeclaredPathArguments(
  toolName: string,
  args: Record<string, unknown>
): Array<{ key: string; paths: string[] }> {
  const declared = permissionPathArgumentKeys(toolName, args);
  const found: Array<{ key: string; paths: string[] }> = [];
  for (const [key, value] of Object.entries(args)) {
    if (declared.has(key) || FACT_ARGUMENT_KEYS.has(key)) continue;
    const candidates = (Array.isArray(value) ? value : [value]).filter(
      (item): item is string => typeof item === "string" && looksLikeFilesystemPath(item)
    );
    if (candidates.length > 0) found.push({ key, paths: candidates.map((item) => item.trim()) });
  }
  return found;
}
