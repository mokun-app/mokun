/**
 * Optional PTY plane for interactive inspector / agent shell sessions.
 * Uses `node-pty` when the optional native addon is present; otherwise callers
 * fall back to the pipe transport. Keeps ShellTaskManager free of a hard
 * native dependency (bundle / CI without build tooling still work).
 */

import { createRequire } from "node:module";

export interface PtySession {
  pid: number;
  /** The program in the foreground right now: the shell itself while it waits at its prompt. */
  foreground?(): string;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(signal?: string): void;
  onData(handler: (data: string) => void): void;
  onExit(handler: (info: { exitCode: number; signal?: number }) => void): void;
}

export interface SpawnPtySessionInput {
  file: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  cols: number;
  rows: number;
}

type NodePtyModule = {
  spawn: (
    file: string,
    args: string[] | string,
    options: {
      name?: string;
      cols?: number;
      rows?: number;
      cwd?: string;
      env?: Record<string, string>;
    }
  ) => {
    pid: number;
    readonly process: string;
    write(data: string): void;
    resize(cols: number, rows: number): void;
    kill(signal?: string): void;
    onData(cb: (data: string) => void): void;
    onExit(cb: (e: { exitCode: number; signal?: number }) => void): void;
  };
};

const require = createRequire(import.meta.url);
let cachedModule: NodePtyModule | null | undefined;

function loadNodePty(): NodePtyModule | null {
  if (cachedModule !== undefined) return cachedModule;
  try {
    const mod = require("node-pty") as NodePtyModule;
    if (typeof mod.spawn !== "function") {
      cachedModule = null;
      return null;
    }
    cachedModule = mod;
    return mod;
  } catch {
    cachedModule = null;
    return null;
  }
}

/** True when the optional `node-pty` native addon loaded successfully. */
export function isPtyAvailable(): boolean {
  return loadNodePty() !== null;
}

/**
 * Spawn a PTY wrapping `file` + `args` (typically the sandboxed shell argv).
 * Returns null when node-pty is unavailable.
 */
export function spawnPtySession(input: SpawnPtySessionInput): PtySession | null {
  const mod = loadNodePty();
  if (!mod) return null;

  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.env)) {
    if (typeof value === "string") env[key] = value;
  }
  if (!env.TERM) env.TERM = "xterm-256color";

  const term = mod.spawn(input.file, input.args, {
    name: "xterm-256color",
    cols: Math.max(20, Math.floor(input.cols)),
    rows: Math.max(5, Math.floor(input.rows)),
    cwd: input.cwd,
    env
  });

  let lastDataAt = Date.now();
  term.onData(() => {
    lastDataAt = Date.now();
  });
  return {
    pid: term.pid,
    foreground: () => term.process,
    write: (data) => term.write(data),
    resize: (cols, rows) => term.resize(Math.max(20, cols), Math.max(5, rows)),
    kill: (signal) => term.kill(signal),
    onData: (handler) => term.onData(handler),
    onExit: (handler) =>
      term.onExit((info) =>
        settleAfterDrain(
          () => lastDataAt,
          () => handler(info)
        )
      )
  };
}

/** After a PTY exit, settle once no data arrived for this long… */
export const PTY_EXIT_DRAIN_QUIET_MS = 25;
/** …but never wait longer than this for trailing output. */
export const PTY_EXIT_DRAIN_MAX_MS = 500; // @provenance cap

/**
 * node-pty can report the exit before the last data event. `PtySession.onExit`
 * therefore fires only once the stream has been quiet briefly (bounded), so
 * every consumer sees the complete output when the task settles.
 */
export function settleAfterDrain(
  lastDataAt: () => number,
  settle: () => void,
  clock: { now: () => number; defer: (fn: () => void, ms: number) => void } = {
    now: Date.now,
    defer: (fn, ms) => {
      setTimeout(fn, ms);
    }
  }
): void {
  const exitedAt = clock.now();
  const check = () => {
    const now = clock.now();
    if (now - lastDataAt() < PTY_EXIT_DRAIN_QUIET_MS && now - exitedAt < PTY_EXIT_DRAIN_MAX_MS) {
      clock.defer(check, PTY_EXIT_DRAIN_QUIET_MS);
      return;
    }
    settle();
  };
  clock.defer(check, PTY_EXIT_DRAIN_QUIET_MS);
}

/** Ctrl-D: end of input on a terminal line discipline. */
export const PTY_EOF = "\u0004";

/**
 * Bytes to write for a stdin request on a PTY. Enter is CR (raw-mode prompts
 * wait for `\r`; canonical mode maps it to `\n`). A terminal has no stdin to
 * close: EOF is Ctrl-D at the start of a line, and a pending partial line
 * needs one Ctrl-D to flush it first.
 */
export function ptyStdinPayload(
  input: string,
  options: { appendNewline: boolean; closeStdin: boolean }
): string {
  const line = options.appendNewline ? `${input}\r` : input;
  if (!options.closeStdin) return line;
  return line === "" || /[\r\n]$/.test(line) ? `${line}${PTY_EOF}` : `${line}${PTY_EOF}${PTY_EOF}`;
}
