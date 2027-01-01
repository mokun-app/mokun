/** Waiting on a running shell task: the `shell_wait` waits and the foreground wait of `shell_exec`. */

import { sandboxHintContextFor } from "../../../shell/shell-sandbox-hint.js";
import { appendSkillBuildRecoveryHint } from "./shell-recovery-hint.js";
import { tryShellWaitReadiness } from "./shell-readiness-wait.js";
import { type ShellTask } from "../../../shell/shell-task-manager.js";
import { getShellManager } from "../../../shell/shell-task-registry.js";
import { currentToolCallSignal, toolCallAborted } from "../../../../utils/tool-call-context.js";
import { shellPromptHint, toShellTaskView } from "./shell-task-view.js";
import { shellLiveOutputReporter } from "./shell-live-output.js";
import { readModelShellWindow } from "../../../shell/terminal-text.js";
import { shellOutputTotalChars } from "../../../shell/shell-output-window.js";
import { waitForShellChange } from "../../../shell/shell-output-wait.js";
import { getModelVisibleTask, noteModelObserved } from "./shell-model-task.js";
import {
  formatForegroundExecResult,
  formatStoppedByUser,
  reportTaskProgram
} from "./shell-foreground-result.js";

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
 * How long `shell_start` watches a new task before answering: a command that
 * cannot run ends within it and is reported as ended, not as running.
 * @provenance design
 */
const START_WATCH_MS = 2_000;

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
    const untilReport = reportLiveOutput(task);
    await awaitShellChange(task, Math.min(timeoutMs - (Date.now() - start), untilReport));
    task = manager.get(taskId);
    if (!task) break;
  }
  if (!task) return JSON.stringify({ success: false, error: "task not found", task_id: taskId });
  noteModelObserved(workspaceRoot, task);
  if (task.stoppedByUser) return formatStoppedByUser(task);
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

/**
 * The answer of a `shell_start` whose task has already ended when it is written:
 * its exit code and output tail. `undefined` for a task still running.
 */
export async function answerEndedShellStart(
  workspaceRoot: string,
  taskId: string,
  offeredTools?: ReadonlySet<string>
): Promise<string | undefined> {
  const manager = getShellManager(workspaceRoot);
  const deadline = Date.now() + START_WATCH_MS;
  let task = manager.get(taskId);
  while (task?.status === "running" && Date.now() < deadline && !toolCallAborted()) {
    await awaitShellChange(task, deadline - Date.now());
    task = manager.get(taskId);
  }
  if (!task || task.status === "running") return undefined;
  noteModelObserved(workspaceRoot, task);
  const window = readModelShellWindow(task, shellOutputTotalChars(task) - 8_000);
  const output = appendSkillBuildRecoveryHint(
    window.text,
    task.command,
    task.exitCode ?? 0,
    sandboxHintContextFor(task, task.status !== "completed", offeredTools)
  );
  const code =
    task.exitCode === null || task.exitCode === undefined ? "" : ` (exit ${task.exitCode})`;
  const ended = JSON.stringify({
    success: task.status === "completed",
    ...toShellTaskView(task),
    output_tail: output,
    message: `The command has already ended: ${task.status}${code}. It is not running; no notice follows.`
  });
  return reportTaskProgram(task, task.output, ended);
}

/** `shell_wait`: a readiness wait (port / URL) or the task-exit wait. */
export async function runShellWait(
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
 * The foreground wait of a `shell_exec`: the settled result, or why the wait ended
 * with the task still running (budget, Stop, or a prompt waiting for input).
 */
export async function awaitForegroundExec(
  manager: ReturnType<typeof getShellManager>,
  taskId: string,
  startupWaitMs: number,
  offeredTools?: ReadonlySet<string>
): Promise<{ result: string } | { askedForInput: boolean }> {
  const start = Date.now();
  const reportLiveOutput = shellLiveOutputReporter();
  while (Date.now() - start < startupWaitMs) {
    const current = manager.get(taskId);
    if (!current) break;
    if (current.status !== "running") {
      return { result: formatForegroundExecResult(current, offeredTools) };
    }
    // A user stop ends the wait; the task itself stays the manager's to stop.
    if (toolCallAborted()) break;
    const untilReport = reportLiveOutput(current);
    const remainingMs = startupWaitMs - (Date.now() - start);
    // A prompt that stays unanswered never ends by waiting: hand it back now.
    const prompting = shellPromptHint(current).needs_input === true;
    if (prompting && Date.now() - (current.lastOutputAt ?? current.startedAt) >= PROMPT_SETTLE_MS) {
      return { askedForInput: true };
    }
    await awaitShellChange(
      current,
      Math.min(remainingMs, untilReport, prompting ? PROMPT_SETTLE_MS : remainingMs)
    );
  }
  return { askedForInput: false };
}
