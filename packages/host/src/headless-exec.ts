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
import { statSync } from "node:fs";

import {
  appDefaultPickOf,
  disposeRuntimeProcessResources,
  listSessions,
  readSession,
  parsePermissionRule,
  setSessionHeadless,
  type ParsedPermissionRule,
  unknownErrorMessage
} from "@mokun/runtime";

import { resolveModelName } from "./commands/model-name.js";
import { bootRuntime } from "./gui-server.js";
import type { GuiRuntimeContext } from "./gui/gui-runtime-context.js";
import { pickableChoicesFor } from "./gui/model-catalog-wiring.js";
import { setSessionPermissionRules } from "./gui/permission-settings-wiring.js";
import { openSessionScope } from "./gui/session-focus.js";
import { saveSessionScope } from "./gui/session-persist.js";
import { claimScopeForRun } from "./gui/session-peer-sync.js";
import type { SessionScope } from "./gui/session-scope.js";
import type { ExecOptions } from "./headless-exec-args.js";
import { answerAsksHeadless, type Refusal } from "./headless-exec-refusals.js";
import { commandOutcome, writeExecResult } from "./headless-exec-result.js";
import { captureStderr, type ExecStderr } from "./headless-exec-stderr.js";
import { watchExecStop, type ExecStop } from "./headless-exec-stop.js";
import { streamMessages } from "./headless-stream.js";

export { answerAsksHeadless };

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

/** `--model`: this chat's pick only, never the app default. Returns what is wrong with the name. */
async function applyExecModel(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  wanted: string
): Promise<string | undefined> {
  const found = await resolveModelName(wanted, pickableChoicesFor(ctx, ctx.settings), async () => {
    const provider = (ctx.settings.provider ?? "").trim();
    const outcome = await ctx.modelDiscovery.refresh(provider, "explicit");
    return { provider, models: outcome.catalog?.models.map((model) => model.id) ?? [] };
  });
  if ("error" in found) return found.error;
  scope.store.setState((prev) => ({
    ...prev,
    activeModel: found.model,
    activeProvider: found.provider || prev.activeProvider
  }));
  return undefined;
}

const RUNNING_ELSEWHERE =
  "this chat is running in another Mokun window or process; try again when it has finished";

/** The conversation the run continues or starts, focused; a bad `--resume` / `--continue` is a usage error. */
function openExecScope(
  ctx: GuiRuntimeContext,
  options: ExecOptions
): SessionScope | { error: string } {
  const resolved = resolveExecSessionId(options, {
    latestSessionId: () => listSessions(ctx.workspaceRoot)[0]?.id,
    sessionExists: (id) => readSession(id) !== null
  });
  if ("error" in resolved) return resolved;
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
  return claimScopeForRun(ctx, scope) ? scope : { error: RUNNING_ELSEWHERE };
}

/**
 * Mark the chat a run starts as headless, as soon as it holds the prompt and so can be saved.
 * The returned function ends the watch and marks a chat that only the shutdown stored.
 */
export function markStartedChat(
  scope: Pick<SessionScope, "sessionId"> & {
    store: Pick<SessionScope["store"], "getState" | "subscribe">;
  },
  save: () => void
): () => void {
  let done = false;
  const attempt = () => {
    if (done || !scope.store.getState().messages.some((m) => m.role === "user")) return;
    done = true;
    save();
    setSessionHeadless(scope.sessionId);
  };
  const unsubscribe = scope.store.subscribe(attempt);
  attempt();
  return () => {
    unsubscribe();
    setSessionHeadless(scope.sessionId);
  };
}

/** One submit in `scope`; a throw is a harness error. `stop` ends it as the Stop button does. */
export async function runExecPrompt(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  prompt: string,
  say: ExecStderr["say"],
  stop?: AbortSignal
): Promise<{ exitCode: number; outcome: string | undefined }> {
  let exitCode = 2;
  let outcome: string | undefined;
  const cancel = () => scope.controller.cancel();
  stop?.addEventListener("abort", cancel, { once: true });
  try {
    await ctx.ensureWorkspaceBoundaryReady();
    await ctx.mcpStacks.ensure(ctx.mcpStacks.rootFor(scope));
    // Asked again: a peer may have started or finished a turn while the servers connected.
    if (!claimScopeForRun(ctx, scope)) throw new Error(RUNNING_ELSEWHERE);
    if (stop?.aborted) return { exitCode: 1, outcome: "cancelled" };
    const before = scope.store.getState().messages;
    await scope.controller.sendComposer(prompt);
    outcome =
      scope.controller.lastRunOutcome() ?? commandOutcome(before, scope.store.getState().messages);
    exitCode = execExitCode(outcome);
  } catch (error) {
    say(`[mokun exec] run failed: ${unknownErrorMessage(error)}`);
    outcome = "failed";
    exitCode = 2;
  } finally {
    stop?.removeEventListener("abort", cancel);
  }
  return { exitCode, outcome };
}

/** Save the conversation (for --resume) and stop everything this run started. */
async function shutdownExecRuntime(
  ctx: GuiRuntimeContext,
  stopKnowledgeFreshnessSync: () => void
): Promise<void> {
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
}

/** The run in a booted runtime, from opening its chat to the written result. */
async function runInScope(
  ctx: GuiRuntimeContext,
  options: ExecOptions,
  scope: SessionScope,
  say: ExecStderr["say"],
  startedAt: number,
  stop: ExecStop
): Promise<number> {
  if (options.permissionMode) {
    scope.store.setState((prev) => ({ ...prev, approvalMode: options.permissionMode! }));
  }
  const write = (line: unknown) => process.stdout.write(`${JSON.stringify(line)}\n`);
  const before = scope.store.getState();
  const asked: Refusal[] = [];
  const stopAnswering = answerAsksHeadless(scope, options, [], asked);
  const stopStreaming =
    options.outputFormat === "stream-json" ? streamMessages(scope, write) : undefined;
  if (options.outputFormat === "stream-json") {
    write({ type: "start", session_id: scope.sessionId, workspace: ctx.workspaceRoot });
  }

  let run: { exitCode: number; outcome: string | undefined };
  try {
    run = await runExecPrompt(ctx, scope, options.prompt, say, stop.signal);
  } finally {
    stopAnswering();
    stopStreaming?.();
  }
  if (run.outcome === "cancelled" && stop.signal.aborted) {
    run.exitCode = stop.exitCode() ?? run.exitCode;
    say(`[mokun exec] stopped; to continue: mokun exec --resume ${scope.sessionId}`);
  }
  writeExecResult(ctx, options, { scope, ...run, startedAt, before, asked }, { write, say });
  return run.exitCode;
}

async function bootAndRun(options: ExecOptions, stderr: ExecStderr): Promise<number> {
  const rules = sessionRules(options);
  if ("error" in rules) {
    stderr.say(`[mokun exec] ${rules.error}`);
    return 2;
  }
  if (!statSync(options.workspace, { throwIfNoEntry: false })?.isDirectory()) {
    stderr.say(`[mokun exec] --workspace: no folder ${options.workspace}`);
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

  const scope = openExecScope(ctx, options);
  const problem =
    "error" in scope
      ? scope.error
      : options.model && (await applyExecModel(ctx, scope, options.model));
  if ("error" in scope || problem) {
    stderr.say(`[mokun exec] ${problem}`);
    await shutdownExecRuntime(ctx, stopKnowledgeFreshnessSync);
    return 2;
  }
  const started = !options.resume && !options.continueLast;
  const marked = started ? markStartedChat(scope, () => saveSessionScope(ctx, scope)) : undefined;
  const stop = watchExecStop(() => {
    stderr.release(false);
    void disposeRuntimeProcessResources().finally(() => process.exit(stop.exitCode()));
  });
  const exitCode = await runInScope(ctx, options, scope, stderr.say, startedAt, stop);
  // Ctrl+C reaches the connector servers too: what they say about it stays held, nothing failed.
  if (exitCode !== 0 && !stop.signal.aborted) stderr.release(true);
  await shutdownExecRuntime(ctx, stopKnowledgeFreshnessSync);
  marked?.();
  stop.release();
  return exitCode;
}

export async function runExec(options: ExecOptions): Promise<number> {
  const stderr = captureStderr(options.verbose);
  routeConsoleToStderr();
  try {
    const exitCode = await bootAndRun(options, stderr);
    stderr.release(false);
    return exitCode;
  } catch (error) {
    stderr.release(true);
    throw error;
  }
}
