/**
 * The read-only half of the effect registry (`tool-effects.ts`).
 *
 * `TOOL_EFFECTS` rows exist for tools that write, shell or mutate the
 * repository — read tools carry no row. "No row" would otherwise read as
 * "harmless", and every tool whose side effect lives outside the workspace
 * (MCP tools, stdin to a running shell, instruction / image / MCP-server
 * tools) would slip through plan mode and read-only agents. This module makes
 * read-only an explicit DECLARATION: a builtin with no row is read-only only
 * when it is listed here; anything else — including every bridged MCP tool
 * not declared read-only by its server — is treated as mutating by the
 * fail-closed readers (plan mode, named explore agents).
 * `tool-effects-read-only.test.ts` ratchets that every builtin is classified.
 */

import { parseDocumentRef } from "../utils/document-ref.js";
import { resolveEffectiveArtifactToolName } from "./artifact/artifact-actions.js";
import { normalizeSelector } from "./tool-selectors.js";
import {
  extractWritePathsFromArgs,
  resolveToolCallEffects,
  toolCallIsReadOnly,
  type LiveStateObservation
} from "./tool-effects.js";
import { parseNormalizedToolArguments } from "../agent/dialect/tool-arg-normalize.js";
import { isObserveOnlyShellCommand } from "./shell/shell-live-probe.js";
import { BUILTIN_EFFECT_WITHOUT_ROW } from "./tool-effects-unrowed.js";

/**
 * Builtins with no effect row that only inspect, search, verify or keep harness
 * state, each with how a batch may schedule it. `parallel` only reads the
 * workspace, the web or stored knowledge, so its order within one assistant turn
 * is unobservable (results land in call order either way); `ordered` touches
 * session, UI, process or index state, or is heavy enough that overlapping it is
 * not a win, and keeps model order.
 */
const READ_ONLY_BUILTIN_SCHEDULING: Readonly<Record<string, "parallel" | "ordered">> = {
  workspace_pwd: "parallel",
  workspace_ls: "parallel",
  workspace_read: "parallel",
  workspace_reduce: "parallel",
  workspace_read_skeleton: "parallel",
  workspace_read_symbol: "parallel",
  workspace_find_references: "parallel",
  workspace_search_structural: "parallel",
  workspace_navigate: "parallel",
  workspace_glob: "parallel",
  workspace_search: "parallel",
  workspace_consistency_check: "parallel",
  workspace_contract_check: "parallel",
  workspace_integration_check: "parallel",
  workspace_asset_integration_check: "parallel",
  workspace_perf_scan: "parallel",
  workspace_quality_scan: "parallel",
  workspace_verify_project: "parallel",
  workspace_web_smoke: "parallel",
  recall_memories: "parallel",
  search_docs: "parallel",
  search_project_knowledge: "parallel",
  list_project_documents: "parallel",
  web_search: "parallel",
  web_scrape: "parallel",
  shell_read: "parallel",
  shell_list: "parallel",
  scip_index_workspace: "ordered",
  workspace_browser_verify: "ordered",
  workspace_environment_check: "ordered",
  workspace_package_security_check: "ordered",
  list_artifacts: "ordered",
  read_artifact: "ordered",
  validate_artifact: "ordered",
  shell_wait: "ordered",
  shell_kill: "ordered",
  extract_memory: "ordered",
  list_project_chats: "ordered",
  read_project_chat: "ordered",
  project_map: "ordered",
  workplan: "ordered",
  update_todo_list: "ordered",
  request_user_input: "ordered",
  request_run_goal: "ordered",
  list_sessions: "ordered",
  read_session: "ordered",
  read_terminal: "ordered",
  mark_chapter: "ordered",
  suggest_side_task: "ordered",
  draft_email: "ordered",
  show_places: "ordered",
  create_inline_widget: "ordered",
  load_skill: "ordered",
  mokun_app_status: "parallel",
  get_artifact_craft: "ordered",
  search_mcp_tools: "ordered",
  deep_research: "ordered"
};

export const READ_ONLY_BUILTIN_TOOLS: ReadonlySet<string> = new Set(
  Object.keys(READ_ONLY_BUILTIN_SCHEDULING)
);

/**
 * Scheduling-read-only builtins that run project code or write a store: they
 * schedule like readers, but they do not merely observe.
 */
export const EXECUTING_OR_WRITING_BUILTIN_TOOLS: ReadonlySet<string> = new Set(
  Object.keys(BUILTIN_EFFECT_WITHOUT_ROW).filter((name) => READ_ONLY_BUILTIN_TOOLS.has(name))
);

/** Builtins that only observe: what plan mode and read-only agents may run. */
export const OBSERVE_ONLY_BUILTIN_TOOLS: ReadonlySet<string> = new Set(
  [...READ_ONLY_BUILTIN_TOOLS].filter((name) => !EXECUTING_OR_WRITING_BUILTIN_TOOLS.has(name))
);

export const PARALLEL_READ_ONLY_TOOLS: ReadonlySet<string> = new Set(
  Object.entries(READ_ONLY_BUILTIN_SCHEDULING)
    .filter(([, scheduling]) => scheduling === "parallel")
    .map(([name]) => name)
);

/**
 * Builtins whose whole effect is a card the chat draws from their arguments
 * (chips, a map, a widget, an e-mail draft the user opens themselves, a chapter
 * mark, a side-task chip): no file, store, message or session is touched, so a
 * dry run shows them for real instead of listing them as something to grant.
 */
export const CHAT_CARD_TOOLS: ReadonlySet<string> = new Set([
  "suggest_followups",
  "show_places",
  "create_inline_widget",
  "draft_email",
  "suggest_side_task",
  "mark_chapter"
]);

/**
 * Tools a dry run may really execute: they only look, or only draw a chat card
 * ({@link CHAT_CARD_TOOLS}). Narrower than plan mode's read-only list on
 * purpose — verifiers, smoke runs and environment checks run project code, the
 * index tool and memory extraction write stores, `shell_kill` stops a process.
 * A tool missing here is simulated.
 */
export const DRY_RUN_READ_TOOLS: ReadonlySet<string> = new Set([
  ...CHAT_CARD_TOOLS,
  "workspace_pwd",
  "workspace_ls",
  "workspace_read",
  "workspace_reduce",
  "workspace_read_skeleton",
  "workspace_read_symbol",
  "workspace_find_references",
  "workspace_search_structural",
  "workspace_navigate",
  "workspace_glob",
  "workspace_search",
  "recall_memories",
  "search_docs",
  "search_project_knowledge",
  "list_project_documents",
  "web_search",
  "web_fetch",
  "web_scrape",
  "browser",
  "git",
  "read_skill_file",
  "shell_read",
  "shell_list",
  "shell_wait",
  "shell_task",
  "list_artifacts",
  "read_artifact",
  "list_project_chats",
  "read_project_chat",
  "list_sessions",
  "read_session",
  "session",
  "update_todo_list",
  "load_skill",
  "mokun_app_status",
  "search_mcp_tools"
]);

/** The lifecycle handlers of `shell_task` that only observe a running task. */
export const DRY_RUN_OBSERVING_SHELL_HANDLERS: ReadonlySet<string> = new Set([
  "shell_read",
  "shell_list",
  "shell_wait"
]);

/**
 * Read-only builtins whose result is another conversation's transcript: what
 * that chat fetched and read and what further sessions sent it, none of it
 * written by this chat's user (`provenance/result-origin.ts`).
 */
export const TRANSCRIPT_READ_TOOLS: ReadonlySet<string> = new Set([
  "read_session",
  "read_project_chat"
]);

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

/**
 * Ask mode, for a call with no effect row: whether it may change the user's
 * files or run their code. Declared read-only and Mokun-internal tools do not;
 * everything else does, so an undeclared tool fails closed. A bridged `mcp_*`
 * tool is answered by its own consent plane (read-only hint, the user's
 * always-allow list, else the dialog default), not here.
 */
export function unrowedToolMayChangeUserWork(toolName: string): boolean {
  if (toolName.startsWith("mcp_") || OBSERVE_ONLY_BUILTIN_TOOLS.has(toolName)) return false;
  return BUILTIN_EFFECT_WITHOUT_ROW[toolName] !== "mokunInternal";
}

export interface ReadOnlyCallContext {
  /**
   * Bridged MCP tools: whether the server declared this tool read-only
   * (`readOnlyHint`, or a host-declared read-only server) — the same rule
   * read-only sub-agents use. Absent → not read-only.
   */
  isMcpToolReadOnly?: (toolName: string) => boolean;
}

/**
 * The call is DECLARED read-only: its effect row resolves to no mutation, it
 * is a listed read-only builtin, or it is an MCP tool its server declared
 * read-only. Unknown tools are not.
 */
export function toolCallDeclaredReadOnly(
  toolName: string,
  args?: Record<string, unknown> | string,
  context: ReadOnlyCallContext = {}
): boolean {
  if (resolveToolCallEffects(toolName, args ?? {})) return toolCallIsReadOnly(toolName, args ?? {});
  if (toolName.startsWith("mcp_")) return context.isMcpToolReadOnly?.(toolName) === true;
  return OBSERVE_ONLY_BUILTIN_TOOLS.has(toolName);
}

/**
 * The call may share a parallel batch with its neighbours: a listed read-only
 * builtin, a row that declares `parallelSafe` for this call, or a bridged MCP
 * tool whose server declared it read-only. Anything else keeps model order.
 */
export function toolCallParallelSafe(
  toolName: string,
  args?: Record<string, unknown> | string,
  context: ReadOnlyCallContext = {}
): boolean {
  if (toolName.startsWith("mcp_")) return context.isMcpToolReadOnly?.(toolName) === true;
  return (
    PARALLEL_READ_ONLY_TOOLS.has(toolName) ||
    resolveToolCallEffects(toolName, args ?? {})?.parallelSafe === true
  );
}

/**
 * Read-only builtins (no effect row) that observe state changing without the
 * model acting. Rows with a selector (`shell_task`, `browser`) declare it
 * per call as `observesLiveState`; this is the same declaration for the
 * name-keyed ones.
 */
const LIVE_OBSERVER_BUILTINS: Readonly<
  Record<string, (args: Record<string, unknown>) => LiveStateObservation | undefined>
> = {
  shell_read: () => "poll",
  shell_list: () => "poll",
  shell_wait: () => "wait",
  read_terminal: () => "poll",
  subagent_task: (args) => {
    const action = normalizeSelector(args.action);
    return action === "wait" ? "wait" : action === "list" ? "poll" : undefined;
  }
};

/** How this call observes live state, or `undefined` when it acts or reads stable data. */
export function toolCallObservesLiveState(
  toolName: string,
  args?: Record<string, unknown> | string
): LiveStateObservation | undefined {
  const resolved = typeof args === "string" ? parseNormalizedToolArguments(args) : (args ?? {});
  // A shell command is judged by its result only when it provably just looks
  // (`git status`, `ls`, a health-check GET, `docker ps`); one that may change
  // something stays a repeat the identical-call guard rejects.
  if (toolName === "shell_exec") {
    const command = resolved.command;
    return typeof command === "string" && isObserveOnlyShellCommand(command) ? "poll" : undefined;
  }
  const row = resolveToolCallEffects(toolName, args ?? {});
  if (row) return row.observesLiveState;
  return LIVE_OBSERVER_BUILTINS[toolName]?.(resolved);
}

/**
 * A blocking wait returned because its timeout ran out, not because its
 * condition held. Matched on the field, not parsed: a steer suffix may follow
 * the JSON, and the same text quoted inside `output_tail` is escaped.
 */
export function resultTimedOutWaiting(resultText: string): boolean {
  return /"timed_out_waiting"\s*:\s*true/.test(resultText);
}
