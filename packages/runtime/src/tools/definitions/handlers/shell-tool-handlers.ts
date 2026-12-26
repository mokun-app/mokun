import path from "node:path";

import { getLoginShellEnv } from "../../../platform/login-shell-env.js";
import {
  overlapsDeferredExecution,
  resolveDeferredExecutionPaths
} from "../../../sandbox/cache-paths.js";
import { resolveContainedWorkingDirectory } from "./shell/shell-working-directory.js";
import {
  appendOsSandboxHint,
  interpretShellCommandResult,
  outputIsOsSandboxDenialOnly,
  reportsProgramExit,
  sandboxHintContextFor
} from "../../shell/shell-result-interpretation.js";
import { appendSkillBuildRecoveryHint } from "./shell/shell-recovery-hint.js";
import {
  noteShellOutlivedWait,
  resolveShellStartupWaitMs
} from "../../shell/shell-startup-wait.js";
import { tryShellWaitReadiness } from "./shell/shell-readiness-wait.js";
import {
  guardShellPackagePolicies,
  guardShellStdinPackagePolicies,
  type ShellPolicyOptions
} from "./shell/shell-policies.js";
import {
  getShellManager,
  type ShellStartOptions,
  type ShellTask
} from "../../shell/shell-task-manager.js";
import { currentShellTaskOwner } from "../../shell/shell-task-owner.js";
import {
  currentToolCallSignal,
  refuseAsHarness,
  reportProgramResult,
  toolCallAborted
} from "../../../utils/tool-call-context.js";
import { runFrontdoorDelegate } from "../../frontdoor-delegation.js";
import { shellPromptHint, toShellTaskView } from "./shell/shell-task-view.js";
import { shellLiveOutputReporter } from "./shell/shell-live-output.js";
import { modelShellText, readModelShellWindow } from "../../shell/terminal-text.js";
import { shellOutputTotalChars } from "../../shell/shell-output-window.js";
import { waitForShellChange } from "../../shell/shell-output-wait.js";
import { resolveShellTaskHandlerName } from "../../shell/shell-task-actions.js";
import { inSandboxSwitchNote } from "../../../sandbox/in-sandbox-switches.js";
import type { SandboxWideningStore } from "../../../sandbox/types.js";
import {
  inContextDocuments,
  primaryWriteGrantPath,
  resolveWriteSandboxRoots,
  type WorkspaceGrant
} from "../../sandbox-roots.js";

export { resolveShellTaskHandlerName } from "../../shell/shell-task-actions.js";

/**
 * How often a file-backed task is re-read while waited on: its output and exit
 * reach the manager only through `get()`, so there is no event to wait for.
 * @provenance design
 */
const FILE_BACKED_REFRESH_MS = 200;

/**
 * How long a prompt-like last line must stay unanswered before the foreground
 * wait hands the task back: a log line that only looks like a prompt is
 * followed by more output well within it.
 * @provenance design
 */
const PROMPT_SETTLE_MS = 2_000;

/**
 * Wakes on the task's next output, its settle, the call's abort or after
 * `remainingMs`; a file-backed task also wakes every `FILE_BACKED_REFRESH_MS`.
 */
function awaitShellChange(task: ShellTask, remainingMs: number): Promise<void> {
  const seen = shellOutputTotalChars(task);
  return waitForShellChange(
    task,
    () => task.status !== "running" || shellOutputTotalChars(task) > seen,
    task.outputPath ? Math.min(remainingMs, FILE_BACKED_REFRESH_MS) : remainingMs,
    currentToolCallSignal()
  );
}

/** Exit-wait for `shell_wait`: wait until the task settles, the call aborts or the budget runs out. */
async function runShellWaitExit(
  workspaceRoot: string,
  taskId: string,
  timeoutMs: number,
  offeredTools?: ReadonlySet<string>
): Promise<string> {
  const manager = getShellManager(workspaceRoot);
  const start = Date.now();
  let task = getModelVisibleTask(workspaceRoot, taskId);
  if (!task) return JSON.stringify({ success: false, error: "task not found", task_id: taskId });
  const reportLiveOutput = shellLiveOutputReporter();
  while (task.status === "running" && Date.now() - start < timeoutMs && !toolCallAborted()) {
    reportLiveOutput(task);
    await awaitShellChange(task, timeoutMs - (Date.now() - start));
    task = manager.get(taskId);
    if (!task) break;
  }
  if (!task) return JSON.stringify({ success: false, error: "task not found", task_id: taskId });
  noteModelObserved(workspaceRoot, task);
  const window = readModelShellWindow(task, shellOutputTotalChars(task) - 8_000);
  const output = appendSkillBuildRecoveryHint(
    window.text,
    task.command,
    task.exitCode ?? 0,
    sandboxHintContextFor(task, task.status === "failed" || task.status === "error", offeredTools)
  );
  const waited = JSON.stringify({
    success: true,
    ...toShellTaskView(task),
    timed_out_waiting: task.status === "running",
    output_tail: output
  });
  return reportTaskProgram(task, task.output, waited);
}

/** `shell_wait`: a readiness wait (port / URL) or the task-exit wait. */
async function runShellWait(
  workspaceRoot: string,
  args: Record<string, unknown>,
  offeredTools?: ReadonlySet<string>
): Promise<string> {
  const taskId = typeof args.task_id === "string" ? args.task_id.trim() : "";
  if (!taskId) throw new Error("shell_wait requires task_id");
  const timeoutMs =
    typeof args.timeout_ms === "number"
      ? Math.max(100, Math.min(120_000, args.timeout_ms))
      : 30_000;
  // Readiness wait: poll a port or URL inside this one call instead of
  // burning a turn per shell poll.
  const readiness = await tryShellWaitReadiness(
    args,
    timeoutMs,
    taskId,
    () => getModelVisibleTask(workspaceRoot, taskId),
    currentToolCallSignal()
  );
  if (readiness === undefined)
    return runShellWaitExit(workspaceRoot, taskId, timeoutMs, offeredTools);
  const settled = getModelVisibleTask(workspaceRoot, taskId);
  if (settled && settled.status !== "running") noteModelObserved(workspaceRoot, settled);
  return readiness;
}

/**
 * A remembered "always allow" folder keeps working in the shell sandbox — the
 * user granted exactly that path — unless it is, holds or lies in a place that
 * runs later OUTSIDE the sandbox (shell startup files, login-started
 * programs, `PATH` directories, git config, credential stores; the home
 * folder itself holds them all). Such a grant stays a file-tool grant and the
 * shell asks (escalate) instead: a remembered `~/.zshrc` would otherwise be
 * writable by every command of every chat and project.
 */
function shellWritableGrants(grants: readonly WorkspaceGrant[]): WorkspaceGrant[] {
  const remembered = grants.some((grant) => grant.origin === "allowed-write-path");
  if (!remembered) return [...grants];
  const deferred = resolveDeferredExecutionPaths({
    pathEnv: [getLoginShellEnv().PATH, process.env.PATH].filter(Boolean).join(path.delimiter)
  });
  return grants.filter(
    (grant) =>
      grant.origin !== "allowed-write-path" || !overlapsDeferredExecution(grant.path, deferred)
  );
}

export function resolveShellStartOptions(
  workspaceRoot: string,
  args: Record<string, unknown>,
  grants: readonly WorkspaceGrant[] = [],
  skillStateDir?: string,
  widening?: SandboxWideningStore
): { options: ShellStartOptions } | { blocked: string } {
  // Write grants only: a read-only grant is neither a cwd nor Seatbelt-writable.
  const writeRoots = resolveWriteSandboxRoots({ grants });
  const sandboxWritable = [
    ...resolveWriteSandboxRoots({ grants: shellWritableGrants(grants) }),
    ...(skillStateDir ? [skillStateDir] : [])
  ];
  const readOnlyDocuments = inContextDocuments({ grants });
  const cwdResult = resolveContainedWorkingDirectory(
    workspaceRoot,
    typeof args.working_directory === "string" ? args.working_directory : undefined,
    writeRoots,
    { base: primaryWriteGrantPath({ grants }) }
  );
  if (!cwdResult.ok) return { blocked: cwdResult.error };
  const owner = currentShellTaskOwner();
  return {
    options: {
      cwd: cwdResult.cwd,
      ...(sandboxWritable.length > 0 ? { writableRoots: sandboxWritable } : {}),
      ...(readOnlyDocuments.length > 0 ? { readOnlyDocuments } : {}),
      ...(args.escalate === true ? { escalate: true } : {}),
      ...(widening
        ? { widening: { store: widening, roots: [workspaceRoot, ...sandboxWritable] } }
        : {}),
      // A model-requested terminal is wider than the GUI default: fewer
      // wrapped lines for the same output.
      ...(args.tty === true || args.tty === "true" ? { pty: true, cols: 160, rows: 48 } : {}),
      ...(owner ? { owner } : {})
    }
  };
}

/**
 * Model-facing task lookup: the user's inspector terminal is never visible to
 * (or controllable by) the model. Looking at a task records that the model has
 * seen its current state.
 */
function getModelVisibleTask(workspaceRoot: string, taskId: string): ShellTask | undefined {
  const task = getShellManager(workspaceRoot).get(taskId);
  return task && task.origin !== "inspector" ? task : undefined;
}

function noteModelObserved(workspaceRoot: string, task: ShellTask): void {
  getShellManager(workspaceRoot).markObservedByModel(task.id);
}

/** A `shell_exec` that settled inside its foreground wait — an ordinary tool result. */
export function formatForegroundExecResult(
  current: ShellTask,
  offeredTools?: ReadonlySet<string>
): string {
  const result = formatForegroundExecBody(current, offeredTools);
  const text = current.networkNote ? `${result}\n(network: ${current.networkNote})` : result;
  return reportTaskProgram(current, modelShellText(current, current.output), text);
}

/** States the program result (and its own verdict on itself) when the task ran to an exit. */
function reportTaskProgram(task: ShellTask, outputText: string, rendered: string): string {
  // The OS sandbox refusing the command is the environment's verdict, not a failed call: the
  // result already carries the escalation offer, so it is information, never a failure streak.
  if (outputIsOsSandboxDenialOnly(outputText.trim())) return reportProgramResult(rendered, false);
  if (!reportsProgramExit(task, outputText)) return rendered;
  const verdict = interpretShellCommandResult(
    task.command,
    task.exitCode ?? 0,
    outputText,
    task.printedStdout
  );
  return reportProgramResult(rendered, verdict.isError);
}

/** Exported for the killed-status regression test. */
export function formatForegroundExecBody(
  current: ShellTask,
  offeredTools?: ReadonlySet<string>
): string {
  const text = modelShellText(current, current.output);
  const trimmed = text.trim();
  const exitCode = current.exitCode ?? 0;
  const exitInfo = interpretShellCommandResult(
    current.command,
    exitCode,
    text,
    current.printedStdout
  );
  const suffix = current.outputTruncated ? "\n(output truncated)" : "";
  const killed = current.status === "killed";
  if (exitInfo.isError || current.status === "failed" || current.status === "error" || killed) {
    // The spawn fact lets a plain "permission denied" (docker socket) get the
    // escalate guidance; a silent or killed run says nothing about the sandbox.
    const body = appendSkillBuildRecoveryHint(
      trimmed || "(no output)",
      current.command,
      exitCode,
      sandboxHintContextFor(current, !killed, offeredTools)
    );
    // A killed task has no meaningful exit code — reporting `exit 0` would
    // claim success for a command that never finished.
    if (killed) {
      const why = exitInfo.message ? ` — ${exitInfo.message}` : "";
      return `Error: command was killed${why}${body ? `\n${body}` : ""}${suffix}`;
    }
    if (exitCode === 0 && exitInfo.message) {
      return `Error: ${exitInfo.message}${body ? `\n${body}` : ""}${suffix}`;
    }
    return `Error: command exited with code ${exitCode}${body ? `\n${body}` : ""}${suffix}`;
  }
  const semanticNote =
    exitInfo.message && exitCode !== 0 ? `\n(${exitInfo.message}; exit ${exitCode})` : "";
  const sandboxFact = sandboxHintContextFor(current, false, offeredTools);
  if (!trimmed.length) {
    const silent = `(exit ${exitCode}: no output${exitInfo.message ? `; ${exitInfo.message}` : ""})`;
    return appendOsSandboxHint(silent, "", sandboxFact);
  }
  const body = appendSkillBuildRecoveryHint(trimmed, current.command, exitCode, sandboxFact);
  return `${body}${semanticNote}${suffix}`;
}

export { buildFileBackedShellScripts } from "../../shell/shell-spawn.js";
export { killAllShellTasks } from "../../shell/shell-task-manager.js";

const SHELL_TOOL_NAMES = new Set([
  "shell_exec",
  "shell_start",
  "shell_task",
  "shell_read",
  "shell_wait",
  "shell_stdin",
  "shell_kill",
  "shell_list"
]);

type ShellToolOptions = ShellPolicyOptions & {
  grants?: readonly WorkspaceGrant[];
  /** The single active skill's state dir — the only skill-state path this command may write. */
  skillStateDir?: string;
  /** Active-skill env exports, run before the command without becoming part of it. */
  envPrefix?: string;
  /** This chat's sandbox widenings (what its user allowed after a denial). */
  sandboxWidening?: SandboxWideningStore;
  /** Folders of the skills this chat may read (`skillGrantRoots`): the shell reads them too. */
  skillReadRoots?: readonly string[];
};

/** What the active and readable skills add to a spawn. */
function skillSpawnOptions(
  options: ShellToolOptions
): Pick<ShellStartOptions, "envPrefix" | "readOnlyRoots"> {
  return {
    ...(options.envPrefix ? { envPrefix: options.envPrefix } : {}),
    ...(options.skillReadRoots?.length ? { readOnlyRoots: [...options.skillReadRoots] } : {})
  };
}

async function runShellExec(
  workspaceRoot: string,
  args: Record<string, unknown>,
  options: ShellToolOptions
): Promise<string> {
  const command = typeof args.command === "string" ? args.command.trim() : "";
  if (!command) throw new Error("shell_exec requires command");
  const guarded = guardShellPackagePolicies(command);
  if (guarded.blocked) return refuseAsHarness(guarded.blocked);
  // 0 = no hard timeout: a forgotten background service must not die on a
  // timer; an explicit timeout_ms (clamped 5s–1h) still arms the kill.
  const hardTimeoutMs =
    typeof args.timeout_ms === "number" ? Math.max(5_000, Math.min(3_600_000, args.timeout_ms)) : 0;
  const startupWaitMs = resolveShellStartupWaitMs(command, workspaceRoot, {
    ...(typeof args.startup_wait_ms === "number" ? { startupWaitMs: args.startup_wait_ms } : {}),
    ...(hardTimeoutMs > 0 ? { timeoutMs: hardTimeoutMs } : {})
  });

  // Compatibility behavior:
  // - start command immediately as a background task
  // - wait briefly for quick commands
  // - if still running, return task metadata (non-blocking)
  const startOpts = resolveShellStartOptions(
    workspaceRoot,
    args,
    options.grants,
    options.skillStateDir,
    options.sandboxWidening
  );
  if ("blocked" in startOpts) return refuseAsHarness(startOpts.blocked);
  const manager = getShellManager(workspaceRoot);
  // `exec` origin: if this outlives the foreground wait, the model is
  // implicitly waiting on it (a final answer is held until it settles).
  const task = manager.start(command, hardTimeoutMs, {
    ...startOpts.options,
    ...skillSpawnOptions(options),
    origin: "exec"
  });
  const start = Date.now();
  const reportLiveOutput = shellLiveOutputReporter();
  let askedForInput = false;
  while (Date.now() - start < startupWaitMs) {
    const current = manager.get(task.id);
    if (!current) break;
    if (current.status !== "running") {
      return formatForegroundExecResult(current, options.offeredTools);
    }
    // A user stop ends the wait; the task itself stays the manager's to stop.
    if (toolCallAborted()) break;
    reportLiveOutput(current);
    const remainingMs = startupWaitMs - (Date.now() - start);
    // A prompt that stays unanswered never ends by waiting: hand it back now.
    const prompting = shellPromptHint(current).needs_input === true;
    if (prompting && Date.now() - (current.lastOutputAt ?? current.startedAt) >= PROMPT_SETTLE_MS) {
      askedForInput = true;
      break;
    }
    await awaitShellChange(
      current,
      prompting ? Math.min(remainingMs, PROMPT_SETTLE_MS) : remainingMs
    );
  }

  const current = manager.get(task.id) ?? task;
  // Settled between the last poll and now: still a foreground result.
  if (current.status !== "running")
    return formatForegroundExecResult(current, options.offeredTools);
  // From here the model holds it as a background handle (settle notice, final-answer hold).
  if (typeof args.startup_wait_ms !== "number" && !askedForInput && !toolCallAborted()) {
    noteShellOutlivedWait(command, workspaceRoot, startupWaitMs);
  }
  manager.markBackgrounded(current.id);
  const hangNote = inSandboxSwitchNote(current.containment?.helper, current.command);
  return JSON.stringify({
    success: true,
    backgrounded: true,
    ...toShellTaskView(current),
    message:
      "Command is still running in the background. Continue other work — a system notice arrives when it settles. Prefer that over sleep/poll; use shell_task action=read or action=wait only if you need output before the notice." +
      (hangNote ? ` ${hangNote}` : "")
  });
}

function runShellStart(
  workspaceRoot: string,
  args: Record<string, unknown>,
  options: ShellToolOptions
): string {
  const command = typeof args.command === "string" ? args.command.trim() : "";
  if (!command) throw new Error("shell_start requires command");
  const guarded = guardShellPackagePolicies(command);
  if (guarded.blocked) return refuseAsHarness(guarded.blocked);
  // 0 = no hard timeout (same rule as shell_exec): dev servers and other
  // deliberately started services outlive any timer; timeout_ms still kills.
  const timeoutMs =
    typeof args.timeout_ms === "number" ? Math.max(5_000, Math.min(3_600_000, args.timeout_ms)) : 0;
  const startOpts = resolveShellStartOptions(
    workspaceRoot,
    args,
    options.grants,
    options.skillStateDir,
    options.sandboxWidening
  );
  if ("blocked" in startOpts) return refuseAsHarness(startOpts.blocked);
  const task = getShellManager(workspaceRoot).start(command, timeoutMs, {
    ...startOpts.options,
    ...skillSpawnOptions(options)
  });
  return JSON.stringify({
    success: true,
    ...toShellTaskView(task),
    message:
      "Started in background. It keeps running across turns, with every process it forks, until it exits, you stop it with shell_task action=kill, or this conversation ends; a port it binds stays taken until then. Continue other work — a system notice arrives when it settles. Prefer that over sleep/poll; use shell_task action=read or action=wait only if you need output before the notice."
  });
}

function runShellRead(
  workspaceRoot: string,
  args: Record<string, unknown>,
  options: ShellToolOptions
): string {
  const taskId = typeof args.task_id === "string" ? args.task_id.trim() : "";
  if (!taskId) throw new Error("shell_read requires task_id");
  const task = getModelVisibleTask(workspaceRoot, taskId);
  if (!task) return JSON.stringify({ success: false, error: "task not found", task_id: taskId });
  noteModelObserved(workspaceRoot, task);
  const offset = typeof args.offset === "number" ? Math.max(0, Math.floor(args.offset)) : 0;
  const maxChars =
    typeof args.max_chars === "number"
      ? Math.max(200, Math.min(16_000, Math.floor(args.max_chars)))
      : 4_000;
  // Offsets are absolute positions in everything the task emitted (raw
  // stream), stable while the bounded head+tail window rolls.
  const window = readModelShellWindow(task, offset, maxChars);
  const read = JSON.stringify({
    success: true,
    ...toShellTaskView(task),
    offset: window.offset,
    next_offset: window.nextOffset,
    total_chars: window.totalChars,
    has_more: task.status === "running" || window.nextOffset < window.totalChars,
    ...(window.omitted
      ? { omitted_range: window.omitted, tail_starts_at: window.tailStartsAt }
      : {}),
    output: appendOsSandboxHint(
      window.text,
      task.output,
      sandboxHintContextFor(
        task,
        task.status === "failed" || task.status === "error",
        options.offeredTools
      )
    )
  });
  return reportTaskProgram(task, task.output, read);
}

function runShellStdin(workspaceRoot: string, args: Record<string, unknown>): string {
  const taskId = typeof args.task_id === "string" ? args.task_id.trim() : "";
  if (!taskId) throw new Error("shell_stdin requires task_id");
  const rawInput = typeof args.input === "string" ? args.input : "";
  // stdin is not a side door past the shell airlock: an interactive shell
  // runs these lines as commands, so they pass the same package policies.
  const guardedInput = guardShellStdinPackagePolicies(rawInput);
  if (guardedInput.blocked) return refuseAsHarness(guardedInput.blocked);
  const input = rawInput;
  const appendNewline = typeof args.append_newline === "boolean" ? args.append_newline : true;
  const closeStdin =
    typeof args.close_stdin === "boolean"
      ? args.close_stdin
      : typeof args.close_stdin_after === "boolean"
        ? args.close_stdin_after
        : false;
  const manager = getShellManager(workspaceRoot);
  if (!getModelVisibleTask(workspaceRoot, taskId)) {
    return JSON.stringify({ success: false, task_id: taskId, error: "task not found" });
  }
  const result = manager.write(taskId, input, { appendNewline, closeStdin });
  const task = manager.get(taskId);
  if (!result.ok) {
    return JSON.stringify({
      success: false,
      task_id: taskId,
      error: result.reason ?? "write failed",
      ...(task ? toShellTaskView(task) : {})
    });
  }
  return JSON.stringify({
    success: true,
    ...(task ? toShellTaskView(task) : { task_id: taskId }),
    bytes_written: result.bytesWritten ?? 0,
    closed_stdin: result.closedStdin === true,
    message: result.closedStdin ? "input sent and stdin closed" : "input sent"
  });
}

function runShellKill(workspaceRoot: string, args: Record<string, unknown>): string {
  const taskId = typeof args.task_id === "string" ? args.task_id.trim() : "";
  if (!taskId) throw new Error("shell_kill requires task_id");
  const manager = getShellManager(workspaceRoot);
  if (!getModelVisibleTask(workspaceRoot, taskId)) {
    return JSON.stringify({ success: false, task_id: taskId, error: "task not found" });
  }
  const result = manager.kill(taskId);
  if (!result.ok) {
    return JSON.stringify({
      success: false,
      task_id: taskId,
      error: result.reason ?? "kill failed"
    });
  }
  const task = manager.get(taskId);
  // The model stopped it itself: its settle is not news.
  if (task) noteModelObserved(workspaceRoot, task);
  // The stopped task's view sits under `task`: its `status: "killed"` is what this action achieved,
  // not the action failing, and a top-level status is how a result reports its own outcome.
  return JSON.stringify({
    success: true,
    task_id: taskId,
    message: "kill signal sent",
    ...(task ? { task: toShellTaskView(task) } : {})
  });
}

function runShellList(workspaceRoot: string, args: Record<string, unknown>): string {
  const limit =
    typeof args.limit === "number" ? Math.max(1, Math.min(100, Math.floor(args.limit))) : 20;
  const tasks = getShellManager(workspaceRoot)
    .list(Number.MAX_SAFE_INTEGER)
    .filter((t) => t.origin !== "inspector")
    .slice(0, limit)
    .map((t) => toShellTaskView(t));
  return JSON.stringify({ success: true, tasks });
}

/** `shell_read` clamps `max_chars` to 200–16,000 (default 4,000): the contract its schema states (shell-tools.ts), fixed and not window-scaled. */
export async function handleShellTool(
  name: string,
  workspaceRoot: string,
  args: Record<string, unknown>,
  options: ShellToolOptions = {}
): Promise<string | null> {
  if (!SHELL_TOOL_NAMES.has(name)) return null;
  if (name === "shell_task") {
    const legacyName = resolveShellTaskHandlerName(args.action);
    if (!legacyName) {
      return JSON.stringify({
        success: false,
        error: "shell_task requires action read|wait|stdin|kill|list"
      });
    }
    return runFrontdoorDelegate(legacyName, () =>
      handleShellTool(legacyName, workspaceRoot, args, options)
    );
  }
  if (name === "shell_exec") return runShellExec(workspaceRoot, args, options);

  if (name === "shell_start") return runShellStart(workspaceRoot, args, options);

  if (name === "shell_read") return runShellRead(workspaceRoot, args, options);

  if (name === "shell_wait") return runShellWait(workspaceRoot, args, options.offeredTools);

  if (name === "shell_stdin") return runShellStdin(workspaceRoot, args);

  if (name === "shell_kill") return runShellKill(workspaceRoot, args);

  if (name === "shell_list") return runShellList(workspaceRoot, args);

  return null;
}
