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

import { normalizeSelector } from "./tool-selectors.js";
import {
  resolveToolCallEffects,
  toolCallIsReadOnly,
  type LiveStateObservation
} from "./tool-effects.js";
import { parseNormalizedToolArguments } from "../agent/dialect/tool-arg-normalize.js";
import { isObserveOnlyShellCommand } from "./shell/shell-live-probe.js";
import { BUILTIN_EFFECT_WITHOUT_ROW } from "./tool-effects-unrowed.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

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

/**
 * Builtins that read files or stored knowledge, or only talk to the user, in
 * this process. They never start one, so the OS shell sandbox cannot concern them.
 */
const PROCESS_FREE_TOOLS: ReadonlySet<string> = new Set([
  "workspace_pwd",
  "workspace_ls",
  "workspace_read",
  "workspace_reduce",
  "workspace_read_skeleton",
  "workspace_glob",
  "workspace_search",
  "recall_memories",
  "search_docs",
  "search_project_knowledge",
  "list_project_documents",
  "list_artifacts",
  "read_artifact",
  "request_user_input",
  "update_todo_list"
]);

/**
 * Start readying the OS sandbox ahead of a tool call, and wait for it only when
 * the call may start a process: spawn sites are sync. A plain read must not
 * hang on a sandbox session that takes minutes to start or fail.
 */
export async function awaitSandboxForToolCall(
  toolName: string,
  prepare: () => Promise<unknown>
): Promise<void> {
  const ready = prepare();
  if (!PROCESS_FREE_TOOLS.has(toolName)) {
    await ready;
    return;
  }
  ready.catch((error: unknown) => {
    noteSuppressedError("tool-effects-read-only.awaitSandboxForToolCall", error, "best-effort");
  });
}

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
 * A browser check of a page file: every run gets its own server, browser context
 * and storage, so neighbours cannot see each other. A `url` names a running app
 * whose state one check may change for the next, and the pane's signed-in state
 * is one session: those keep model order.
 */
function checksPageFileOnly(toolName: string, args?: Record<string, unknown> | string): boolean {
  if (toolName !== "workspace_browser_verify") return false;
  const parsed =
    typeof args === "string" ? parseNormalizedToolArguments(args, { toolName }) : (args ?? {});
  return (
    typeof parsed.html_path === "string" &&
    parsed.html_path.trim() !== "" &&
    !parsed.url &&
    parsed.storage_state !== "session"
  );
}

/**
 * The call may share a parallel batch with its neighbours: a listed read-only
 * builtin, a browser check of a page file, a row that declares `parallelSafe` for this call, or a bridged MCP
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
    checksPageFileOnly(toolName, args) ||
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
