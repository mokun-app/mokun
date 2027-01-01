/** The actions on an existing shell task: read, stdin, kill and list. */

import { sandboxHintContextFor } from "../../../shell/shell-sandbox-hint.js";
import { appendOsSandboxHint } from "../../../shell/shell-sandbox-hint.js";
import { guardShellStdinPackagePolicies } from "./shell-policies.js";
import { getShellManager, shellRootsOfProject } from "../../../shell/shell-task-registry.js";
import { refuseAsHarness } from "../../../../utils/tool-call-context.js";
import { toShellTaskView } from "./shell-task-view.js";
import { readModelShellWindow } from "../../../shell/terminal-text.js";
import { getModelVisibleTask, noteModelObserved } from "./shell-model-task.js";
import { reportTaskProgram } from "./shell-foreground-result.js";
import type { ShellPolicyOptions } from "./shell-policies.js";

export function runShellRead(
  workspaceRoot: string,
  args: Record<string, unknown>,
  options: ShellPolicyOptions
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

export function runShellStdin(workspaceRoot: string, args: Record<string, unknown>): string {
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

export function runShellKill(workspaceRoot: string, args: Record<string, unknown>): string {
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

export function runShellList(workspaceRoot: string, args: Record<string, unknown>): string {
  const limit =
    typeof args.limit === "number" ? Math.max(1, Math.min(100, Math.floor(args.limit))) : 20;
  const tasks = getShellManager(workspaceRoot)
    .list(Number.MAX_SAFE_INTEGER)
    .filter((t) => t.origin !== "inspector")
    .slice(0, limit)
    .map((t) => toShellTaskView(t));
  const beside = runningInOtherWorktrees(workspaceRoot);
  return JSON.stringify({
    success: true,
    tasks,
    ...(beside.length > 0
      ? {
          running_in_other_worktrees: beside,
          note: "Other chats of this project started these in their own worktrees; only the user can stop them from here, under Background."
        }
      : {})
  });
}

/** What other chats of the project run in the background, so "nothing is running" is never said of it. */
function runningInOtherWorktrees(workspaceRoot: string) {
  return shellRootsOfProject([workspaceRoot])
    .filter((root) => root !== workspaceRoot)
    .flatMap((root) => getShellManager(root).list(Number.MAX_SAFE_INTEGER))
    .filter((t) => t.status === "running" && t.backgrounded && t.origin !== "inspector")
    .map((t) => ({
      command: t.command,
      cwd: t.cwd,
      started_at: new Date(t.startedAt).toISOString()
    }));
}
