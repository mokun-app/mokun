import type { spawn } from "node:child_process";
import type {
  ReadOnlyDocument,
  SandboxWideningScope,
  ShellContainment
} from "../../sandbox/types.js";
import type { PtySession } from "./shell-pty.js";
import type { ShellTaskOwner } from "./shell-task-owner.js";

export type ShellTaskStatus = "running" | "completed" | "failed" | "killed" | "error";

/**
 * Who started the task and why: `exec` = the model's `shell_exec` (it is
 * implicitly waiting on it once it outlives the foreground wait); `start` =
 * the model's `shell_start` (background on purpose, may live on);
 * `inspector` = the user's GUI terminal — never model-facing.
 */
export type ShellTaskOrigin = "exec" | "start" | "inspector";

export interface ShellTask {
  id: string;
  command: string;
  cwd: string;
  pid: number;
  proc?: ReturnType<typeof spawn>;
  /** Present when transport is `pty` (node-pty session). */
  pty?: PtySession;
  startedAt: number;
  endedAt?: number;
  status: ShellTaskStatus;
  exitCode?: number | null;
  signal?: string | null;
  output: string;
  /** Standard output (not stderr) carried a non-empty line; set only by the pipe transport, which keeps the streams apart. */
  printedStdout?: boolean;
  outputTruncated: boolean;
  outputHead?: string;
  outputTail?: string;
  outputOmittedChars?: number;
  /** Absolute end offset of everything emitted (shell-output-window.ts). */
  outputTotalChars?: number;
  /** When the last chunk arrived (ms since epoch); absent until the task prints. */
  lastOutputAt?: number;
  /**
   * The user's own login shell in a terminal tab (`startInteractiveShell`):
   * unsandboxed, no hard timeout, typed into by the user only. Never a
   * command the model started.
   */
  interactive?: boolean;
  /** An interactive shell has a full-screen program open right now. */
  fullScreenOpen?: boolean;
  /** Hard timeout in ms; 0 = none (the task runs until it exits or is killed). */
  hardTimeoutMs: number;
  /** `group`: programs a finished command left running; their output is not read. */
  transport: "pipe" | "file" | "pty" | "group";
  /** The task that took over what this command left running with `&`. */
  leftRunning?: ShellTask;
  origin: ShellTaskOrigin;
  /** Orchestrator + submit that started it (model-started tasks only). */
  owner?: ShellTaskOwner;
  /** The chat's sandbox widenings this spawn ran under; a denial of the task feeds them. */
  widening?: SandboxWideningScope;
  /** Project documents the sandbox kept read-only for this spawn; a denial naming one is explained. */
  readOnlyDocuments?: ReadOnlyDocument[];
  /**
   * The model holds this task as a background handle: `shell_start`, or a
   * `shell_exec` that outlived its foreground wait. A command that finished in
   * the foreground was never backgrounded and never produces a settle notice.
   */
  backgrounded: boolean;
  /**
   * Last time the model saw this task's state (shell_task read/wait/kill, or a
   * delivered settle notice). A settle the model already observed is not
   * re-announced, and an engaged task does not hold a final answer.
   */
  modelObservedAt?: number;
  cols?: number;
  rows?: number;
  outputPath?: string;
  exitCodePath?: string;
  /** Why the harness ended the task (output cap); re-appended after each log re-read. */
  outputNote?: string;
  /** The OS sandbox left this command fully offline (`ShellSpawnPlan.networkNote`). */
  networkNote?: string;
  /** How the spawn plan wrapped this command in the OS sandbox (fact, not a text guess); absent when it ran unsandboxed. */
  containment?: ShellContainment;
  /** The user ended this command from a client, so its end says nothing about the command itself. */
  stoppedByUser?: true;
  /** What the command changed and whether it is undoable (shell ghost checkpoint). */
  checkpointNote?: string;
  /** File transport: the sandbox wrapper's own stderr, open until the task settles. */
  wrapperErrorFd?: number;
}

export interface ShellStartOptions {
  /** Prefer a real PTY when node-pty is available (inspector / interactive). */
  pty?: boolean;
  cols?: number;
  rows?: number;
  /** Workspace- or grant-contained cwd (spawn only; sandbox profile stays on the project root). */
  cwd?: string;
  /** Write grants the OS sandbox may write besides the project root (chat working folder). */
  writableRoots?: string[];
  /**
   * The user's login shell on a PTY instead of a command: unsandboxed (the
   * user types there, the model cannot), no hard timeout. Needs `node-pty` —
   * there is no pipe fallback — and only the GUI terminal (`origin: "inspector"`).
   */
  interactive?: boolean;
  /** User-approved leave-sandbox for this spawn only. */
  escalate?: boolean;
  /** Default `start`; `shell_exec` passes `exec`; the GUI terminal passes `inspector`. */
  origin?: ShellTaskOrigin;
  /** Model-started tasks: the orchestrator/submit scope (shell-task-owner.ts). */
  owner?: ShellTaskOwner;
  /** Test seam — production uses `SHELL_OUTPUT_CAP`; output size (bytes or characters) past which the task is killed. */
  outputCap?: number;
  /** Shell statements run before the command (active-skill env); never part of `task.command`. */
  envPrefix?: string;
  /** The chat's sandbox widenings (credential files, hosts) applied to this spawn. */
  widening?: SandboxWideningScope;
  /** Project documents kept In context: read-only for the shell inside its writable roots. */
  readOnlyDocuments?: ReadOnlyDocument[];
  /** Folders outside the project this spawn may read: the chat's readable skill packages. */
  readOnlyRoots?: string[];
}

export type ShellTaskSettledHandler = (task: ShellTask) => void;
