import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { buildUserToolEnv } from "../../platform/user-tool-env.js";
import { resolveShellSpawnPlan } from "../../sandbox/index.js";
import { grantableReadRoots } from "../../sandbox/home-read-confinement.js";
import { quotePosixShellArg } from "../../sandbox/linux-bwrap.js";
import type { SandboxWideningScope, ShellContainment } from "../../sandbox/types.js";
import {
  resolveAgentShellExecutable,
  wrapAgentShellCommand
} from "../../sandbox/agent-shell-path.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * Isolate the agent command in its own script file so heredoc terminators are
 * never adjacent to wrapper syntax. Embedding `<<EOF ... EOF` inside
 * `(cmd) > out` glued `)` onto the terminator line and made GUI file-backed
 * shells fail with opaque exit 127 and empty output.
 */
export function buildFileBackedShellScripts(input: {
  command: string;
  commandPath: string;
  outputPath: string;
  exitCodePath: string;
}): { commandScript: string; runnerScript: string } {
  const commandScript = `${wrapAgentShellCommand(input.command.trimEnd())}\n`;
  const agentShell = resolveAgentShellExecutable();
  const runnerScript = [
    "set +e",
    `${quotePosixShellArg(agentShell)} ${quotePosixShellArg(input.commandPath)} > ${quotePosixShellArg(input.outputPath)} 2>&1`,
    "mokun_status=$?",
    `printf '%s' "$mokun_status" > ${quotePosixShellArg(input.exitCodePath)}`,
    'exit "$mokun_status"'
  ].join("\n");
  return { commandScript, runnerScript };
}

/**
 * Nothing in the model's shell can answer an editor or a pager. `true` as the
 * editor "succeeds" without touching the file, so a commit without a message
 * aborts with git's own explanation instead of hanging; `cat` as the pager
 * prints everything at once. An interactive rebase has no such refusal: its
 * todo list is valid as git writes it, so the sequence editor says on stderr
 * that nobody edited it before it lets the rebase run. Applies to the model's
 * shell only, never to the user's terminal tab or the host git path.
 */
export const UNEDITED_REBASE_TODO_NOTE =
  "mokun: this shell has no interactive editor; the rebase todo list was left as git wrote it. To change it, set GIT_SEQUENCE_EDITOR to a command that rewrites the file.";

export const MODEL_SHELL_NONINTERACTIVE_ENV: Readonly<Record<string, string>> = {
  GIT_EDITOR: "true",
  // git appends the todo file as an argument; `true` ignores it.
  GIT_SEQUENCE_EDITOR: `echo '${UNEDITED_REBASE_TODO_NOTE}' >&2; true`,
  EDITOR: "true",
  VISUAL: "true",
  GIT_PAGER: "cat",
  PAGER: "cat",
  MANPAGER: "cat",
  GH_PAGER: "cat",
  SYSTEMD_PAGER: ""
};

export interface ShellPlanInput {
  command: string;
  workspaceRoot: string;
  transport: "pipe" | "file";
  /** Folder the command starts in; the workspace root when absent. */
  cwd?: string;
  /** The line the model wrote, when `command` is a runner script around it. */
  authoredCommand?: string;
  escalate?: boolean;
  writableRoots?: string[] | undefined;
  widening?: SandboxWideningScope | undefined;
  readOnlyFiles?: string[] | undefined;
  /** Folders outside the project the command may read: the chat's readable skill packages. */
  readOnlyRoots?: string[] | undefined;
}

/**
 * The OS-sandboxed spawn plan plus its validated executable. The user's
 * login-shell environment lets shell_exec use a plain `zsh -c` (fast, no rc
 * loading) while still seeing their PATH, NVM, conda, etc. Resolution lives in
 * `platform/login-shell-env.ts` because the language-server installer needs the
 * same answer; the IPC-descriptor stripping that every spawn needs lives with
 * it in `sandbox/run-user-command.ts`.
 */
export function resolveShellPlan(input: ShellPlanInput): {
  binary: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  networkNote?: string;
  /** How the spawn plan wrapped this command in the OS sandbox; absent when it did not. */
  containment?: ShellContainment;
} {
  const skillRoots = grantableReadRoots(input.readOnlyRoots ?? []);
  const plan = resolveShellSpawnPlan({
    command: input.command,
    workspaceRoot: input.workspaceRoot,
    env: buildUserToolEnv({ ...MODEL_SHELL_NONINTERACTIVE_ENV }),
    wrapCommand: wrapAgentShellCommand,
    transport: input.transport,
    ...(input.cwd ? { cwd: input.cwd } : {}),
    ...(input.authoredCommand ? { authoredCommand: input.authoredCommand } : {}),
    escalate: input.escalate === true,
    ...(input.writableRoots?.length ? { extraWritablePaths: input.writableRoots } : {}),
    ...(input.readOnlyFiles?.length ? { readOnlyFiles: input.readOnlyFiles } : {}),
    ...(input.widening ? { widening: input.widening } : {}),
    ...(skillRoots.length ? { extraReadOnlyPaths: skillRoots } : {})
  });
  const binary = plan.argv[0];
  if (!binary) {
    throw new Error("shell spawn plan missing executable");
  }
  return {
    binary,
    args: plan.argv.slice(1),
    env: plan.env,
    ...(plan.containment ? { containment: plan.containment } : {}),
    ...(plan.networkNote ? { networkNote: plan.networkNote } : {})
  };
}

export function spawnShellProcess(
  input: ShellPlanInput & {
    cwd?: string;
    /** File transport: where the sandbox wrapper's own errors go (the runner redirects its own). */
    stderrFd?: number;
  }
): {
  proc: ReturnType<typeof spawn>;
  networkNote?: string;
  containment?: ShellContainment;
} {
  const plan = resolveShellPlan(input);
  const proc = spawn(plan.binary, plan.args, {
    cwd: input.cwd ?? input.workspaceRoot,
    env: plan.env,
    detached: true,
    stdio:
      input.transport === "pipe"
        ? ["pipe", "pipe", "pipe"]
        : ["ignore", "ignore", input.stderrFd ?? "ignore"]
  });
  return {
    proc,
    ...(plan.containment ? { containment: plan.containment } : {}),
    ...(plan.networkNote ? { networkNote: plan.networkNote } : {})
  };
}

export function shouldUseFileBackedShell(): boolean {
  return process.env.MOKUN_FORCE_FILE_BACKED_SHELL === "1";
}

export function isSpawnBadFileDescriptor(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  return code === "EBADF" || unknownErrorMessage(error).includes("EBADF");
}

export function readExitCode(filePath: string): number | null {
  try {
    const raw = readFileSync(filePath, "utf8").trim();
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  } catch (error) {
    noteSuppressedError("shell-spawn.readExitCode", error, "probe");
    return null;
  }
}
