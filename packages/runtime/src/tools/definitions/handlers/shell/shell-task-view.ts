import { interpretShellCommandResult } from "../../../shell/shell-result-interpretation.js";
import type { ShellTask } from "../../../shell/shell-task-manager.js";
import { modelShellText } from "../../../shell/terminal-text.js";

const SHELL_PROMPT_PATTERNS = [
  /\((?:y\/n|Y\/n|y\/N)\)\s*$/i,
  /\[(?:y\/n|Y\/n|y\/N)\]\s*$/i,
  /\(yes\/no\)\s*$/i,
  /\b(?:Do you|Would you|Shall I|Are you sure|Ready to)\b.*\?\s*$/i,
  /Press (?:any key|Enter)/i,
  /Continue\?\s*$/i,
  /Overwrite\?\s*$/i,
  /Proceed\?\s*$/i,
  /password:\s*$/i,
  /passphrase.*:\s*$/i
];

function looksLikeInteractivePrompt(output: string): boolean {
  const tail = output.slice(-2_000).trimEnd();
  if (!tail) return false;
  const lastLine = tail.split(/\r?\n/).pop() ?? "";
  return SHELL_PROMPT_PATTERNS.some((pattern) => pattern.test(lastLine));
}

export function shellPromptHint(task: ShellTask): { needs_input?: boolean; input_hint?: string } {
  if (task.status !== "running") return {};
  if (!looksLikeInteractivePrompt(modelShellText(task, task.output.slice(-4_000)))) return {};
  return {
    needs_input: true,
    input_hint:
      task.transport === "pipe" || task.transport === "pty"
        ? "Output looks like an interactive prompt. Use shell_task with action=stdin and this task_id, or action=kill and rerun with a non-interactive flag/piped input."
        : "Output looks like an interactive prompt, but this task is running through the file-backed fallback and cannot receive stdin. Kill it and rerun with a non-interactive flag or piped input."
  };
}

export function toShellTaskView(task: ShellTask) {
  const exitInfo =
    task.exitCode === undefined || task.exitCode === null
      ? undefined
      : interpretShellCommandResult(
          task.command,
          task.exitCode,
          modelShellText(task, task.output),
          task.printedStdout
        );
  return {
    task_id: task.id,
    command: task.command,
    cwd: task.cwd,
    pid: task.pid,
    transport: task.transport,
    accepts_stdin:
      task.status === "running" && (task.transport === "pipe" || task.transport === "pty"),
    pty: task.transport === "pty",
    cols: task.cols ?? null,
    rows: task.rows ?? null,
    status: task.status,
    started_at: new Date(task.startedAt).toISOString(),
    ended_at: task.endedAt ? new Date(task.endedAt).toISOString() : null,
    running_for_ms: (task.endedAt ?? Date.now()) - task.startedAt,
    ...(task.status === "running"
      ? { silent_for_ms: Date.now() - (task.lastOutputAt ?? task.startedAt) }
      : {}),
    exit_code: task.exitCode ?? null,
    exit_message: exitInfo?.message ?? null,
    signal: task.signal ?? null,
    ...(task.stoppedByUser ? { stopped_by_user: true } : {}),
    output_truncated: task.outputTruncated,
    ...(task.networkNote ? { network_note: task.networkNote } : {}),
    ...shellPromptHint(task)
  };
}
