/**
 * The pane's start page as one runtime projection: the servers this chat's
 * tasks listen with, the project's scripts and the pages recently visited.
 * Clients only render it. The server probe asks the OS who listens
 * (`listening-port-owner.ts`, synchronous), so this is computed when a client
 * asks, never with each state push.
 */

import { getShellManager } from "../../shell/shell-task-registry.js";
import { isFailureLine } from "../../failure-lines.js";
import { handleShellTool } from "./shell-tool-handlers.js";
import { runWithShellTaskOwner } from "../../shell/shell-task-owner.js";
import { listProjectScripts, type ProjectScript } from "../../project-tooling-probe.js";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";
import { isRecord } from "../../../utils/unknown-record.js";
import {
  devServersOfSession,
  type DevServer
} from "../../browser-pane/browser-pane-dev-origins.js";
import { isChatTask } from "../../browser-pane/browser-pane-dev-task.js";
import type { RecentPage } from "../../browser-pane/browser-pane-recent-pages.js";
import type { BrowserPaneVisits } from "../../browser-pane/browser-pane-visits.js";

/**
 * Recent pages the launchpad lists.
 * @provenance design
 */
const LAUNCHPAD_RECENT_MAX = 12;

export interface LaunchpadServer extends Omit<DevServer, "origin"> {
  /** The project script whose command this task runs, when it is one. */
  scriptName?: string;
  /** The icon of this origin when a tab or recent page of it has one. */
  favicon?: string;
}

export interface LaunchpadScript extends ProjectScript {
  /** This chat's running task of the script. */
  taskId?: string;
}

export interface Launchpad {
  servers: LaunchpadServer[];
  scripts: LaunchpadScript[];
  recent: RecentPage[];
}

export interface LaunchpadScope {
  /** The folder the chat's shell runs in; its package.json is the project's. */
  shellRoot: string;
  sessionId: string;
}

function runningTaskIdOf(scope: LaunchpadScope, command: string): string | undefined {
  return getShellManager(scope.shellRoot)
    .list(Number.MAX_SAFE_INTEGER)
    .find(
      (task) =>
        task.status === "running" &&
        task.origin !== "inspector" &&
        task.owner?.sessionId === scope.sessionId &&
        task.command === command
    )?.id;
}

export function buildLaunchpad(scope: LaunchpadScope, visits: BrowserPaneVisits): Launchpad {
  const scripts = listProjectScripts(scope.shellRoot).map((script): LaunchpadScript => {
    const taskId = runningTaskIdOf(scope, script.command);
    return taskId ? { ...script, taskId } : script;
  });
  const servers = devServersOfSession(scope.shellRoot, scope.sessionId).map(
    ({ origin: _origin, ...server }): LaunchpadServer => {
      const script = scripts.find((candidate) => candidate.command === server.command);
      const favicon = visits.faviconOf(server.url);
      return {
        ...server,
        ...(script ? { scriptName: script.name } : {}),
        ...(favicon ? { favicon } : {})
      };
    }
  );
  return { servers, scripts, recent: visits.recent(LAUNCHPAD_RECENT_MAX) };
}

export type StartScriptResult =
  | { success: true; taskId: string; command: string; alreadyRunning?: true }
  | { success: false; error: string };

/** `SomeError: what happened`, the form most runtimes report an uncaught error in. */
const NAMED_ERROR_LINE = /^\s*[\w.]*(?:error|exception)\w*(?:\s*\[[^\]]*\])?:\s*\S/i;

/** The line of the output that names the failure says more than an exit code. */
function whyItEnded(command: string, ended: Record<string, unknown>): string {
  const output = typeof ended.output_tail === "string" ? ended.output_tail : "";
  const lines = output.split("\n");
  const named = lines.find((line) => NAMED_ERROR_LINE.test(line));
  const reason = (named ?? lines.find(isFailureLine))?.trim();
  return reason ? `${command}: ${reason}` : `${command} ended right away.`;
}

/**
 * Start `command` as a background task of this chat through the `shell_start`
 * path (sandbox, package policies, the chat's task owner), so the ports it
 * listens on count as the chat's dev origins.
 */
async function startChatTask(
  scope: LaunchpadScope,
  command: string,
  workingDirectory?: string
): Promise<StartScriptResult> {
  let raw: string | null;
  try {
    raw = await runWithShellTaskOwner(
      { orchestrator: {}, submit: {}, sessionId: scope.sessionId },
      () =>
        handleShellTool("shell_start", scope.shellRoot, {
          command,
          ...(workingDirectory ? { working_directory: workingDirectory } : {})
        })
    );
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw ?? "");
  } catch (error) {
    noteSuppressedError("browser-pane-launchpad.startResult", error, "probe");
    // A refusal is plain text: it is the reason.
    return { success: false, error: raw?.trim() || "The script could not be started." };
  }
  if (!isRecord(parsed) || typeof parsed.task_id !== "string") {
    return { success: false, error: "The script could not be started." };
  }
  if (parsed.success === false) return { success: false, error: whyItEnded(command, parsed) };
  return { success: true, taskId: parsed.task_id, command };
}

/**
 * Start script `name` of the project as a background task of this chat. Only a
 * name travels: the command is rebuilt from package.json.
 */
export async function startProjectScript(
  scope: LaunchpadScope,
  name: string
): Promise<StartScriptResult> {
  const script = listProjectScripts(scope.shellRoot).find((candidate) => candidate.name === name);
  if (!script) return { success: false, error: `This project has no script "${name}".` };
  const running = runningTaskIdOf(scope, script.command);
  if (running) {
    return { success: true, taskId: running, command: script.command, alreadyRunning: true };
  }
  return startChatTask(scope, script.command);
}

/**
 * Run one of this chat's own tasks again, the way it ran: a running one is
 * stopped first. Only a task id travels; the command is the one the chat
 * already ran (`devTaskOfUrl` names the task of a failed page).
 */
export async function restartChatTask(
  scope: LaunchpadScope,
  taskId: string
): Promise<StartScriptResult> {
  const manager = getShellManager(scope.shellRoot);
  const task = manager.get(taskId);
  if (!task || !isChatTask(task, scope.sessionId)) {
    return { success: false, error: "This chat has no such task." };
  }
  const { command, cwd } = task;
  if (task.status === "running") {
    const killed = manager.kill(taskId);
    if (!killed.ok) return { success: false, error: killed.reason ?? "The task did not stop." };
  }
  return startChatTask(scope, command, cwd === scope.shellRoot ? undefined : cwd);
}
