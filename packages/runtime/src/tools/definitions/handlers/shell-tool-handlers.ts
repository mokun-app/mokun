import path from "node:path";
import { getLoginShellEnv } from "../../../platform/login-shell-env.js";
import {
  overlapsDeferredExecution,
  resolveDeferredExecutionPaths
} from "../../../sandbox/cache-paths.js";
import { resolveContainedWorkingDirectory } from "./shell/shell-working-directory.js";
import {
  noteShellOutlivedWait,
  resolveShellStartupWaitMs
} from "../../shell/shell-startup-wait.js";
import { guardShellPackagePolicies, type ShellPolicyOptions } from "./shell/shell-policies.js";
import { type ShellStartOptions } from "../../shell/shell-task-manager.js";
import { getShellManager } from "../../shell/shell-task-registry.js";
import { currentShellTaskOwner } from "../../shell/shell-task-owner.js";
import { refuseAsHarness, toolCallAborted } from "../../../utils/tool-call-context.js";
import { runFrontdoorDelegate } from "../../frontdoor-delegation.js";
import { toShellTaskView } from "./shell/shell-task-view.js";
import { resolveShellTaskHandlerName } from "../../shell/shell-task-actions.js";
import { inSandboxSwitchNote } from "../../../sandbox/in-sandbox-switches.js";
import type { SandboxWideningStore } from "../../../sandbox/types.js";
import { wideningOfCall } from "../../approval/one-run-widening.js";
import {
  inContextDocuments,
  primaryWriteGrantPath,
  resolveReadSandboxRoots,
  resolveWriteSandboxRoots,
  type WorkspaceGrant
} from "../../sandbox-roots.js";
import { formatForegroundExecResult } from "./shell/shell-foreground-result.js";
import { runShellWait, awaitForegroundExec, answerEndedShellStart } from "./shell/shell-wait.js";
import {
  runShellRead,
  runShellStdin,
  runShellKill,
  runShellList
} from "./shell/shell-task-operations.js";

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
  chatWidening?: SandboxWideningStore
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
  const widening = wideningOfCall(chatWidening);
  return {
    options: {
      cwd: cwdResult.cwd,
      ...(sandboxWritable.length > 0 ? { writableRoots: sandboxWritable } : {}),
      ...(readOnlyDocuments.length > 0 ? { readOnlyDocuments } : {}),
      ...(args.escalate === true ? { escalate: true } : {}),
      ...(widening
        ? {
            widening: {
              store: widening,
              roots: [workspaceRoot, ...sandboxWritable],
              attached: resolveReadSandboxRoots({ grants })
            }
          }
        : {}),
      // A model-requested terminal is wider than the GUI default: fewer
      // wrapped lines for the same output.
      ...(args.tty === true || args.tty === "true" ? { pty: true, cols: 160, rows: 48 } : {}),
      ...(owner ? { owner } : {})
    }
  };
}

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
  const waited = await awaitForegroundExec(manager, task.id, startupWaitMs, options.offeredTools);
  if ("result" in waited) return waited.result;
  const { askedForInput } = waited;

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

async function runShellStart(
  workspaceRoot: string,
  args: Record<string, unknown>,
  options: ShellToolOptions
): Promise<string> {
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
  const ended = await answerEndedShellStart(workspaceRoot, task.id, options.offeredTools);
  if (ended !== undefined) return ended;
  return JSON.stringify({
    success: true,
    ...toShellTaskView(task),
    message:
      "Started in background. It keeps running across turns, with every process it forks, until it exits, you stop it with shell_task action=kill, or this conversation ends; a port it binds stays taken until then. Continue other work — a system notice arrives when it settles. Prefer that over sleep/poll; use shell_task action=read or action=wait only if you need output before the notice."
  });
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
