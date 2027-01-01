import { ptyStdinPayload } from "./shell-pty.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type { ShellTask } from "./shell-task-types.js";
import { childInput } from "../../utils/child-input.js";

export function resizeShellTask(
  task: ShellTask,
  cols: number,
  rows: number
): { ok: boolean; reason?: string; cols?: number; rows?: number } {
  if (task.status !== "running") return { ok: false, reason: `task is ${task.status}` };
  if (task.transport !== "pty" || !task.pty) {
    return { ok: false, reason: "task is not a PTY session" };
  }
  const safeCols = Math.max(20, Math.floor(cols));
  const safeRows = Math.max(5, Math.floor(rows));
  try {
    task.pty.resize(safeCols, safeRows);
    task.cols = safeCols;
    task.rows = safeRows;
    return { ok: true, cols: safeCols, rows: safeRows };
  } catch (error) {
    return { ok: false, reason: `resize failed: ${unknownErrorMessage(error)}` };
  }
}

export function writeShellTaskInput(
  task: ShellTask,
  input: string,
  options: { appendNewline: boolean; closeStdin: boolean }
): { ok: boolean; reason?: string; bytesWritten?: number; closedStdin?: boolean } {
  if (task.status !== "running") return { ok: false, reason: `task is ${task.status}` };

  if (task.transport === "pty" && task.pty) {
    // CR for Enter, Ctrl-D for EOF (`ptyStdinPayload`).
    const payload = ptyStdinPayload(input, options);
    try {
      task.pty.write(payload);
    } catch (error) {
      return { ok: false, reason: `stdin write failed: ${unknownErrorMessage(error)}` };
    }
    return {
      ok: true,
      bytesWritten: Buffer.byteLength(payload, "utf8"),
      closedStdin: options.closeStdin
    };
  }

  const stdin = task.proc ? childInput(task.proc, "shell-task") : undefined;
  if (!stdin || stdin.destroyed || task.transport !== "pipe") {
    return {
      ok: false,
      reason:
        "task does not accept stdin. It may be using the file-backed shell fallback; kill it and rerun with a non-interactive flag or piped input."
    };
  }
  const payload = options.appendNewline ? `${input}\n` : input;
  try {
    if (options.closeStdin) {
      stdin.end(payload);
      return {
        ok: true,
        bytesWritten: Buffer.byteLength(payload, "utf8"),
        closedStdin: true
      };
    }
    stdin.write(payload);
  } catch (error) {
    return { ok: false, reason: `stdin write failed: ${unknownErrorMessage(error)}` };
  }
  return {
    ok: true,
    bytesWritten: Buffer.byteLength(payload, "utf8"),
    closedStdin: false
  };
}
