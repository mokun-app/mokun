// `mokun exec` — one task, no GUI.
//
// Boots the same runtime as the GUI server (`bootRuntime`: settings,
// provider, sessions, MCP, skills, hooks, memory, checkpoints, web), runs one
// submit in a session scope and exits with an honest code:
//   0  the run completed
//   1  the harness stopped it (blocked / cancelled) — the task is not done
//   2  harness or usage error
// Nobody answers a dialog here: every permission ask is refused (fail closed)
// unless `--dangerously-skip-sandbox` (which never answers an ask the user's own
// settings or a data-flow check forced); questions to the user are cancelled
// (a run-goal confirmation is accepted, as the GUI's default would be).

import { randomUUID } from "node:crypto";
import path from "node:path";

import {
  completePermissionAsk,
  completeUserInputAsk,
  disposeRuntimeProcessResources,
  listSessions,
  readSession,
  parseApprovalMode,
  parsePermissionRule,
  type ApprovalMode,
  type ParsedPermissionRule,
  type StoreMessage,
  unknownErrorMessage
} from "@mokun/runtime";

import { bootRuntime } from "./gui-server.js";
import { setSessionPermissionRules } from "./gui/permission-settings-wiring.js";
import { headlessRefusal } from "./headless-permission.js";
import { openSessionScope } from "./gui/session-lifecycle.js";
import type { SessionScope } from "./gui/session-scope.js";
import { appDefaultPickOf } from "./gui/wire-agent-controller-serving.js";

export type ExecOutputFormat = "text" | "json" | "stream-json";

export interface ExecOptions {
  prompt: string;
  workspace: string;
  outputFormat: ExecOutputFormat;
  resume?: string;
  continueLast: boolean;
  permissionMode?: ApprovalMode;
  allowedTools: string[];
  disallowedTools: string[];
  dangerouslySkipSandbox: boolean;
}

export const EXEC_USAGE =
  "Usage: mokun exec [--workspace <dir>] [--output-format text|json|stream-json] " +
  "[--resume <session-id> | --continue] [--permission-mode ask|accept-edits|full-auto|plan] " +
  '[--allowed-tools "Bash(npm test:*),Read"] [--disallowed-tools "…"] [--dangerously-skip-sandbox] <prompt>';

const VALUE_FLAGS = new Set([
  "--workspace",
  "--output-format",
  "--resume",
  "--permission-mode",
  "--allowed-tools",
  "--disallowed-tools",
  "-p",
  "--prompt"
]);

/** `Bash(npm test:*),Read` / `Bash(npm test:*) Read` → rules (commas inside parentheses kept). */
export function splitRuleList(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of value) {
    if (char === "(") depth += 1;
    if (char === ")") depth = Math.max(0, depth - 1);
    if (depth === 0 && (char === "," || /\s/.test(char))) {
      if (current.trim()) out.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

export function parseExecArgs(args: readonly string[]): ExecOptions | { error: string } {
  const values = new Map<string, string>();
  const positional: string[] = [];
  const flags = new Set<string>();
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (VALUE_FLAGS.has(arg)) {
      const value = args[i + 1];
      if (value === undefined) return { error: `${arg} needs a value` };
      values.set(arg, value);
      i += 1;
    } else if (arg.startsWith("--")) {
      flags.add(arg);
    } else {
      positional.push(arg);
    }
  }
  const unknown = [...flags].filter(
    (flag) => flag !== "--continue" && flag !== "--dangerously-skip-sandbox"
  );
  if (unknown.length > 0) return { error: `unknown option ${unknown[0]}` };
  const prompt = (values.get("--prompt") ?? values.get("-p") ?? positional.join(" ")).trim();
  if (!prompt) return { error: "a prompt is required" };
  const format = values.get("--output-format") ?? "text";
  if (format !== "text" && format !== "json" && format !== "stream-json") {
    return { error: "--output-format must be text, json or stream-json" };
  }
  const rawMode = values.get("--permission-mode");
  const permissionMode = rawMode === undefined ? undefined : parseApprovalMode(rawMode);
  if (rawMode !== undefined && !permissionMode) {
    return { error: "--permission-mode must be ask, accept-edits, full-auto or plan" };
  }
  const resume = values.get("--resume");
  if (resume && flags.has("--continue")) return { error: "use --resume or --continue, not both" };
  return {
    prompt,
    workspace: path.resolve(values.get("--workspace") ?? process.cwd()),
    outputFormat: format,
    ...(resume ? { resume } : {}),
    continueLast: flags.has("--continue"),
    ...(permissionMode ? { permissionMode } : {}),
    allowedTools: splitRuleList(values.get("--allowed-tools") ?? ""),
    disallowedTools: splitRuleList(values.get("--disallowed-tools") ?? ""),
    dangerouslySkipSandbox: flags.has("--dangerously-skip-sandbox")
  };
}

/** Exit code of a finished run (the turn state machine's terminal phase). */
export function execExitCode(outcome: string | undefined): number {
  if (outcome === "completed") return 0;
  if (outcome === "blocked" || outcome === "cancelled") return 1;
  return 2;
}

function sessionRules(options: ExecOptions): ParsedPermissionRule[] | { error: string } {
  const rules: ParsedPermissionRule[] = [];
  for (const [list, decision] of [
    [options.allowedTools, "allow"],
    [options.disallowedTools, "deny"]
  ] as const) {
    for (const raw of list) {
      const rule = parsePermissionRule(raw, decision, "session");
      if (!rule) return { error: `cannot parse permission rule "${raw}"` };
      rules.push(rule);
    }
  }
  return rules;
}

/** Answer whatever the run asks — there is no one to ask. */
export function answerAsksHeadless(
  scope: SessionScope,
  options: ExecOptions,
  denied: string[]
): () => void {
  return scope.store.subscribe((state) => {
    const permission = state.pendingPermission;
    if (permission) {
      // A forced ask is the user's own decision: the flag never answers it.
      if (options.dangerouslySkipSandbox && permission.forced !== true) {
        completePermissionAsk(scope.store, true);
      } else {
        denied.push(`${permission.toolName}: ${permission.reason}`);
        completePermissionAsk(scope.store, headlessRefusal(permission.forced === true));
      }
    }
    const input = state.pendingUserInput;
    if (input) {
      const step = input.steps[input.stepIndex];
      const accept =
        step?.id === "run_goal" ? step.options.find((option) => option.id !== "keep") : undefined;
      completeUserInputAsk(
        scope.store,
        input.id,
        accept && step
          ? { answers: [{ stepId: step.id, answer: accept.label, optionId: accept.id }] }
          : null
      );
    }
  });
}

const TERMINAL_TOOL_PHASES = new Set(["completed", "failed", "cancelled"]);

/**
 * A message is final once nothing will change it: a tool step when its result
 * is attached (terminal presentation phase — with parallel calls a placeholder
 * can stop being the last message long before its result lands), anything else
 * once a later message exists. `all` (run end) settles everything.
 */
function isSettled(message: StoreMessage, isLast: boolean, all: boolean): boolean {
  if (all) return true;
  if (message.role === "tool" && message.presentation) {
    return TERMINAL_TOOL_PHASES.has(message.presentation.phase);
  }
  return !isLast;
}

function messageSignature(message: StoreMessage): string {
  return JSON.stringify([message.text, message.isError, message.presentation?.phase]);
}

/**
 * stream-json lines for the messages that are final now. Each line carries the
 * message `id`; if a message already written changes afterwards (a late edit
 * in place), it is written again with the same id — consumers key by id and
 * the later line wins.
 */
export function settledMessageLines(
  messages: readonly StoreMessage[],
  emitted: Map<string, string>,
  all: boolean
): unknown[] {
  const lines: unknown[] = [];
  messages.forEach((message, index) => {
    if (!isSettled(message, index === messages.length - 1, all)) return;
    const signature = messageSignature(message);
    const previous = emitted.get(message.id);
    if (previous === signature) return;
    emitted.set(message.id, signature);
    lines.push({
      type: "message",
      id: message.id,
      role: message.role,
      text: message.text,
      ...(message.toolName ? { tool_name: message.toolName } : {}),
      ...(message.toolCallId ? { tool_call_id: message.toolCallId } : {}),
      ...(message.isError !== undefined ? { is_error: message.isError } : {}),
      ...(previous !== undefined ? { update: true } : {})
    });
  });
  return lines;
}

/** stream-json: one line per final message of this run. */
function streamMessages(scope: SessionScope, write: (line: unknown) => void): () => void {
  // A resumed conversation's earlier messages are not part of this run.
  const emitted = new Map<string, string>(
    scope.store.getState().messages.map((message) => [message.id, messageSignature(message)])
  );
  const flush = (all: boolean) => {
    for (const line of settledMessageLines(scope.store.getState().messages, emitted, all)) {
      write(line);
    }
  };
  const unsubscribe = scope.store.subscribe(() => flush(false));
  return () => {
    unsubscribe();
    flush(true);
  };
}

/**
 * Resolves once everything written to `stream` so far has reached the OS. On
 * macOS a pipe is async: `process.exit` right after a large write truncates it.
 */
export function drainStream(stream: NodeJS.WriteStream = process.stdout): Promise<void> {
  return new Promise((resolve) => {
    if (stream.writableLength === 0 && !stream.writableNeedDrain) {
      resolve();
      return;
    }
    // Writes complete in order: this callback fires after every earlier chunk.
    stream.write("", () => resolve());
  });
}

/** Which session the run continues; an unknown `--resume` id is a usage error. */
export function resolveExecSessionId(
  options: Pick<ExecOptions, "resume" | "continueLast">,
  deps: { latestSessionId: () => string | undefined; sessionExists: (id: string) => boolean }
): { sessionId?: string } | { error: string } {
  if (options.resume) {
    return deps.sessionExists(options.resume)
      ? { sessionId: options.resume }
      : { error: `--resume: no session "${options.resume}"` };
  }
  if (!options.continueLast) return {};
  const latest = deps.latestSessionId();
  return latest
    ? { sessionId: latest }
    : { error: "--continue: no earlier session in this workspace" };
}

/** stdout carries only the result protocol (or `mokun mcp`'s JSON-RPC); every log line goes to stderr. */
export function routeConsoleToStderr(): void {
  const toStderr = (...args: unknown[]) => console.error(...args);
  console.log = toStderr;
  console.info = toStderr;
  console.debug = toStderr;
}

export async function runExec(options: ExecOptions): Promise<number> {
  routeConsoleToStderr();
  const rules = sessionRules(options);
  if ("error" in rules) {
    console.error(`[mokun exec] ${rules.error}`);
    return 2;
  }
  setSessionPermissionRules(rules);
  const startedAt = Date.now();
  const { ctx, stopKnowledgeFreshnessSync } = await bootRuntime(
    { workspace: options.workspace },
    // The skip is run-level: every sandbox re-apply reads it (`shell-sandbox-wiring.ts`).
    { headless: true, dangerouslySkipSandbox: options.dangerouslySkipSandbox }
  );
  ctx.reportError = (category, error) =>
    console.error(`[mokun exec] [${category}] ${unknownErrorMessage(error)}`);

  const resolved = resolveExecSessionId(options, {
    latestSessionId: () => listSessions(ctx.workspaceRoot)[0]?.id,
    sessionExists: (id) => readSession(id) !== null
  });
  if ("error" in resolved) {
    console.error(`[mokun exec] ${resolved.error}`);
    return 2;
  }
  const resumeId = resolved.sessionId;
  const scope = resumeId
    ? openSessionScope(ctx, resumeId)
    : ctx.sessionHost.open({
        sessionId: randomUUID(),
        record: null,
        workspaceOverride: null,
        modelPick: appDefaultPickOf(ctx),
        messages: [],
        todos: []
      });
  // Focus without persisting it as the project's active chat (the GUI's choice).
  ctx.sessionHost.focus(scope.sessionId);
  if (options.permissionMode) {
    scope.store.setState((prev) => ({ ...prev, approvalMode: options.permissionMode! }));
  }

  const write = (line: unknown) => process.stdout.write(`${JSON.stringify(line)}\n`);
  const denied: string[] = [];
  const stopAnswering = answerAsksHeadless(scope, options, denied);
  const stopStreaming =
    options.outputFormat === "stream-json" ? streamMessages(scope, write) : undefined;
  if (options.outputFormat === "stream-json") {
    write({ type: "start", session_id: scope.sessionId, workspace: ctx.workspaceRoot });
  }

  let exitCode = 2;
  let outcome: string | undefined;
  try {
    await ctx.ensureWorkspaceBoundaryReady();
    await ctx.mcpStacks.ensure(ctx.mcpStacks.rootFor(scope));
    await scope.controller.sendComposer(options.prompt);
    outcome = scope.controller.lastRunOutcome();
    exitCode = execExitCode(outcome);
  } catch (error) {
    console.error(`[mokun exec] run failed: ${unknownErrorMessage(error)}`);
    outcome = "failed";
    exitCode = 2;
  } finally {
    stopAnswering();
    stopStreaming?.();
  }

  const finalText =
    [...scope.store.getState().messages].reverse().find((message) => message.role === "assistant")
      ?.text ?? "";
  const result = {
    type: "result",
    outcome: outcome ?? "unknown",
    exit_code: exitCode,
    session_id: scope.sessionId,
    duration_ms: Date.now() - startedAt,
    result: finalText,
    ...(denied.length > 0 ? { permission_denials: denied } : {})
  };
  if (options.outputFormat === "text") {
    process.stdout.write(`${finalText.trim()}\n`);
    if (denied.length > 0) console.error(`[mokun exec] refused: ${denied.join("; ")}`);
  } else {
    write(result);
  }

  // Save the conversation (for --resume) and stop everything this run started.
  try {
    ctx.sessionHost.shutdown();
    await disposeRuntimeProcessResources();
    stopKnowledgeFreshnessSync();
    await ctx.mcpStacks.shutdown();
    ctx.memoryService?.close();
    await ctx.projectKnowledgeIndex?.close();
    ctx.docsyncController.close();
  } catch (error) {
    console.error(`[mokun exec] cleanup: ${unknownErrorMessage(error)}`);
  }
  return exitCode;
}
