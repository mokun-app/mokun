/** Summaries of shell command and background-task results for the GUI and history. */

import { asScalarString } from "../../../utils/unknown-record.js";
import { truncate } from "../../../utils/text-utils.js";
import { phrase, textPhrase } from "../../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { resolveEffectiveShellToolName } from "../../../tools/shell/shell-task-actions.js";
import { unknownErrorMessage, noteSuppressedError } from "../../../utils/unknown-error.js";
import {
  cappedPhrase,
  chromePhrase,
  failurePhrase,
  linesOf
} from "../../../tools/tool-result/result-phrase.js";

const SHELL_TASK_TOOLS: ReadonlySet<string> = new Set([
  "shell_start",
  "shell_task",
  "shell_read",
  "shell_wait",
  "shell_stdin",
  "shell_kill",
  "shell_list"
]);

/** The command echo (plus background marker) of `shell_exec`. */
export function formatShellExecResult(
  rawOutput: string,
  args: Record<string, unknown> | undefined
): DisplayPhrase {
  if (rawOutput.startsWith("{")) {
    try {
      const parsed = JSON.parse(rawOutput) as Record<string, unknown>;
      if (parsed.success === true && parsed.backgrounded === true) {
        const cmd = typeof args?.command === "string" ? args.command.trim() : "";
        return phrase("result.shell.backgrounded", {
          task: asScalarString(parsed.task_id),
          status: asScalarString(parsed.status, "running"),
          command: cmd ? `\n$ ${cmd}` : ""
        });
      }
    } catch (error) {
      noteSuppressedError("tool-result-shell-formatters.formatToolResult#6", error, "probe");
    }
  }
  const command = typeof args?.command === "string" ? args.command.trim() : "";
  const output = rawOutput.trim();
  if (output.length === 0) {
    return command
      ? phrase("result.shell.no_output", { command })
      : phrase("result.shell.no_output_bare");
  }
  const lines = output.split("\n");
  const maxLines = 20;
  const shown = textPhrase(
    `${command ? `$ ${command}\n` : "$ "}${lines.slice(0, maxLines).join("\n")}`
  );
  return lines.length > maxLines
    ? linesOf([shown, phrase("result.shell.more_lines", { count: lines.length - maxLines })])
    : shown;
}

/** The task output block of a read or wait: the waiting-for-input note, then the preview (or the empty note). */
function taskOutputLines(
  head: DisplayPhrase,
  needsInput: boolean,
  output: string,
  empty: DisplayPhrase | undefined
): DisplayPhrase[] {
  return [
    head,
    ...(needsInput ? [phrase("result.shell.waiting_input")] : []),
    ...(output ? [textPhrase(truncate(output, 800))] : empty ? [empty] : [])
  ];
}

function formatShellTaskPayload(
  toolName: string,
  parsed: Record<string, unknown>
): DisplayPhrase | null {
  const task = asScalarString(parsed.task_id);
  if (toolName === "shell_start") {
    return phrase("result.shell.started", {
      task,
      pid: parsed.pid != null ? ` (pid ${asScalarString(parsed.pid)})` : ""
    });
  }
  if (toolName === "shell_read") {
    const head = textPhrase(`↳ ${task} [${asScalarString(parsed.status, "unknown")}]`);
    const lines = taskOutputLines(
      head,
      parsed.needs_input === true,
      asScalarString(parsed.output).trim(),
      phrase("result.shell.no_new_output")
    );
    return linesOf(
      parsed.has_more === true ? [...lines, phrase("result.shell.more_output")] : lines
    );
  }
  if (toolName === "shell_wait") {
    // A readiness probe answers with ready/detail and no task status.
    if (parsed.ready === true) {
      return parsed.detail
        ? phrase("result.shell.ready_detail", { task, detail: asScalarString(parsed.detail) })
        : phrase("result.shell.ready", { task });
    }
    const status = asScalarString(parsed.status, "unknown");
    const head = phrase(
      parsed.timed_out_waiting === true ? "result.shell.waiting_timeout" : "result.shell.waiting",
      { task, status }
    );
    return linesOf(
      taskOutputLines(
        head,
        parsed.needs_input === true,
        asScalarString(parsed.output_tail).trim(),
        undefined
      )
    );
  }
  if (toolName === "shell_stdin") {
    if (parsed.success === false) {
      return chromePhrase(
        "failure",
        phrase("result.shell.input_error", {
          task,
          error:
            parsed.error != null
              ? asScalarString(parsed.error)
              : phrase("result.shell.input_failed")
        })
      );
    }
    return phrase(
      parsed.closed_stdin === true ? "result.shell.sent_input_closed" : "result.shell.sent_input",
      { bytes: Number(parsed.bytes_written ?? 0), task }
    );
  }
  if (toolName === "shell_kill")
    return textPhrase(`■ ${task} [${asScalarString(parsed.status, "killed")}]`);
  if (toolName !== "shell_list") return null;
  const tasks = Array.isArray(parsed.tasks) ? parsed.tasks : [];
  if (tasks.length === 0) return phrase("result.shell.no_tasks");
  const rows = tasks
    .slice(0, 8)
    .map((entry) => {
      const t = entry as Record<string, unknown>;
      const id = asScalarString(t.task_id, "unknown");
      const status = asScalarString(t.status, "unknown");
      return `- ${id} [${status}] ${truncate(asScalarString(t.command), 80)}`;
    })
    .join("\n");
  return linesOf([phrase("result.shell.background_commands"), textPhrase(rows)]);
}

/**
 * The background-task tools' summaries; null when `toolName` is not one of
 * them or the output is not JSON. `delegate` formats a `shell_task` call
 * under the tool its action resolves to.
 */
export function formatShellTaskResult(
  toolName: string,
  rawOutput: string,
  args: Record<string, unknown> | undefined,
  delegate: (toolName: string) => DisplayPhrase
): DisplayPhrase | null {
  if (!SHELL_TASK_TOOLS.has(toolName) || !rawOutput.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(rawOutput) as Record<string, unknown>;
    if (parsed.success === false) {
      // Readiness timeouts carry the real reason as `detail` ("port 3080 did
      // not accept a connection within 90000ms"); the generic fallback only
      // fits failures that named nothing.
      return failurePhrase(parsed.detail ?? parsed.error, "result.shell.task_failed");
    }
    if (toolName === "shell_task") {
      const delegated = resolveEffectiveShellToolName(toolName, args);
      if (delegated !== "shell_task") return delegate(delegated);
    }
    return formatShellTaskPayload(toolName, parsed);
  } catch (error) {
    // A malformed payload stays visible instead of dropping the parse failure.
    return cappedPhrase(
      linesOf([
        textPhrase(truncate(rawOutput, 400, "")),
        phrase("result.parse_failed", { error: unknownErrorMessage(error) })
      ]),
      400
    );
  }
}
