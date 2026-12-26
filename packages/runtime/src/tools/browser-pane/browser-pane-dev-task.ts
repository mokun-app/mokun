/**
 * The shell task behind a dev-server address of this chat: what a page that
 * failed to load on it needs to say why (is the server still running, how it
 * exited, its last output) and the one way to bring it back. The lookup reads
 * the origins the tasks announced (`browser-pane-dev-origins.ts`); it never
 * probes a port, because a crashed server is exactly the one nothing listens on.
 */

import { renderTerminalText } from "../shell/terminal-text.js";
import { type ShellTask } from "../shell/shell-task-manager.js";
import { getShellManager } from "../shell/shell-task-registry.js";
import { redactSecretText } from "../../utils/redaction.js";
import { truncate } from "../../utils/text-utils.js";
import { extractLocalServerOrigins, localOriginKey } from "./browser-pane-dev-origins.js";
import type { BrowserPaneDevTask } from "./browser-pane-types.js";

/**
 * Output lines a failed page shows of its server.
 * @provenance design
 */
const DEV_TASK_LOG_LINES = 12;
/**
 * Characters of one such line: a stack frame fits, a minified bundle does not.
 * @provenance design
 */
const DEV_TASK_LOG_LINE_CHARS = 240;
/**
 * How much of the output's end is read to find those lines (the task keeps a bounded window anyway).
 * @provenance cap
 */
const DEV_TASK_LOG_SOURCE_CHARS = 16_000;

export interface DevTaskScope {
  /** The folder the chat's shell runs in. */
  shellRoot: string;
  sessionId: string;
}

/** The task's own, model-started shell tasks; never the user's terminal. */
export function isChatTask(task: ShellTask, sessionId: string): boolean {
  return task.origin !== "inspector" && !task.interactive && task.owner?.sessionId === sessionId;
}

/** Last lines of the output as text: terminal sequences rendered away, secret-shaped strings redacted. */
export function devTaskLog(task: ShellTask): string[] {
  const source = (task.outputTail ?? task.output).slice(-DEV_TASK_LOG_SOURCE_CHARS);
  const lines = redactSecretText(renderTerminalText(source))
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0);
  return lines.slice(-DEV_TASK_LOG_LINES).map((line) => truncate(line, DEV_TASK_LOG_LINE_CHARS));
}

function viewOf(task: ShellTask): BrowserPaneDevTask {
  const exited = task.status !== "running";
  const log = devTaskLog(task);
  return {
    taskId: task.id,
    command: redactSecretText(task.command),
    status: exited ? "exited" : "running",
    ...(exited && typeof task.exitCode === "number" ? { exitCode: task.exitCode } : {}),
    ...(exited && task.signal ? { signal: task.signal } : {}),
    log
  };
}

/** The newest task of this chat that announced the origin of `url`, running or exited. */
export function devTaskOfUrl(scope: DevTaskScope, url: string): BrowserPaneDevTask | undefined {
  const key = localOriginKey(url);
  if (!key || !scope.sessionId) return undefined;
  const task = getShellManager(scope.shellRoot)
    .list(Number.MAX_SAFE_INTEGER)
    .filter(
      (candidate) =>
        isChatTask(candidate, scope.sessionId) &&
        extractLocalServerOrigins(candidate.output).includes(key)
    )
    .sort((a, b) => b.startedAt - a.startedAt)[0];
  return task ? viewOf(task) : undefined;
}
