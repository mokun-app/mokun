/** The result of a shell task that ran to its end, and the verdict it states about itself. */

import {
  interpretShellCommandResult,
  outputIsOsSandboxDenialOnly,
  reportsProgramExit
} from "../../../shell/shell-result-interpretation.js";
import { sandboxHintContextFor } from "../../../shell/shell-sandbox-hint.js";
import { appendOsSandboxHint } from "../../../shell/shell-sandbox-hint.js";
import { appendSkillBuildRecoveryHint } from "./shell-recovery-hint.js";
import { type ShellTask } from "../../../shell/shell-task-manager.js";
import { reportProgramResult } from "../../../../utils/tool-call-context.js";
import { leftRunningNote } from "../../../shell/shell-left-running.js";
import { shellOutputTotalChars } from "../../../shell/shell-output-window.js";
import { modelShellText, readModelShellWindow } from "../../../shell/terminal-text.js";

/** A `shell_exec` that settled inside its foreground wait — an ordinary tool result. */
export function formatForegroundExecResult(
  current: ShellTask,
  offeredTools?: ReadonlySet<string>
): string {
  if (current.stoppedByUser) return formatStoppedByUser(current);
  const result = formatForegroundExecBody(current, offeredTools);
  const network = current.networkNote ? `\n(network: ${current.networkNote})` : "";
  const text = `${result}${network}${leftRunningNote(current)}`;
  return reportTaskProgram(current, modelShellText(current, current.output), text);
}

/**
 * The result of a command the user ended while the answer went on: called off,
 * neither a failure of the command nor a success, with what it printed until then.
 */
export function formatStoppedByUser(task: ShellTask): string {
  const answer = JSON.stringify({
    success: false,
    cancelled: true,
    stopped_by_user: true,
    message:
      "The user stopped this command, not your answer. Go on with what it printed so far; do not start it again unless the user asks or the task cannot be finished without it, and then say so first.",
    output_tail: readModelShellWindow(task, shellOutputTotalChars(task) - 8_000).text.trim()
  });
  return reportProgramResult(answer, true);
}

/** States the program result (and its own verdict on itself) when the task ran to an exit. */
export function reportTaskProgram(task: ShellTask, outputText: string, rendered: string): string {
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
