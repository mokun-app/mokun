import { installRuntimeLogStamp } from "@mokun/runtime";

import { routeConsoleToStderr } from "../headless-exec.js";
import { getBuildHash } from "./build-info.js";
import { registerHardShutdownHook } from "./hard-shutdown.js";
import { startLeaseHeartbeat } from "@mokun/runtime";
import { deleteLockfile, hashWorkspace, writeLockfile, type LeaseInfo } from "@mokun/runtime";
import { killStaleProcesses } from "./lockfile-reaper.js";
import { startParentDeathWatchdog } from "./parent-watchdog.js";

/**
 * Stamps the GUI server's stderr with time, pid and role and returns the boot
 * start time. stdout carries only the ready line the host parses, so every
 * console log goes to stderr. A headless run (`mokun exec`) keeps its stderr as
 * the user's output. The stamp lives until exit.
 */
export function beginBootLog(lockMode: string, headless: boolean): number {
  routeConsoleToStderr();
  if (!headless) installRuntimeLogStamp({ role: `gui-server:${lockMode}` });
  return Date.now();
}

/**
 * The hashes a runtime is known by, and — unless this boot must never touch a
 * live session (`MOKUN_INERT=1`, test hosts) or yields to it (`reapStale`
 * false) — the reaping of stale or orphaned runtimes for the workspace. Live
 * incumbents (fresh heartbeat) are yielded to, not killed.
 */
export async function resolveRuntimeIdentity(
  workspaceRoot: string,
  reapStale: boolean
): Promise<{ workspaceHash: string; buildHash: string }> {
  const workspaceHash = hashWorkspace(workspaceRoot);
  const buildHash = getBuildHash();
  if (reapStale && process.env.MOKUN_INERT !== "1") await killStaleProcesses(workspaceHash);
  return { workspaceHash, buildHash };
}

/**
 * Write the lease and keep its heartbeat fresh so a boot never mistakes this
 * live runtime for an orphan; a hard kill removes both. Returns the heartbeat's
 * stop function. An inert test host writes none: it claimed no folder, and its
 * lease would replace a real runtime's.
 */
export function acquireRuntimeLease(
  workspaceHash: string,
  mode: string,
  port: number,
  lease: LeaseInfo
): () => void {
  if (process.env.MOKUN_INERT === "1") return () => {};
  writeLockfile(workspaceHash, port, mode, lease);
  registerHardShutdownHook(() => deleteLockfile(workspaceHash, mode));
  const stopHeartbeat = startLeaseHeartbeat(workspaceHash, mode);
  registerHardShutdownHook(stopHeartbeat);
  return stopHeartbeat;
}

/**
 * The one stdout line the Mac app reads (port, token, build). Everything else
 * goes to stderr: stdout is a pipe the client only reads until this line
 * arrives, so anything written after it piles up unread.
 */
export function announceReady(port: number, token: string, buildHash: string): void {
  process.stdout.write(JSON.stringify({ port, pid: process.pid, token, buildHash }) + "\n");
}

export interface StopSourceOptions {
  /**
   * Asked when the starter is gone (parent death, or its stdin closing): true keeps the
   * runtime up for its other clients. A signal always stops it.
   */
  keepsRunning?: () => boolean;
  /** Test seam — production reads the process. */
  stdin?: { on(event: string, listener: () => void): unknown; resume(): unknown };
  env?: NodeJS.ProcessEnv;
}

/**
 * Run `cleanup` when the parent app is gone (orphan watchdog), the process is
 * told to stop, or — only when `MOKUN_STOP_ON_STDIN_EOF=1` — its stdin closes
 * (the Windows shell has no signal to send). `onOrphan` runs first on the
 * watchdog path. Returns the watchdog's disposer.
 */
export function cleanupOnParentDeathOrSignal(
  cleanup: (exitCode: number) => Promise<void>,
  onOrphan?: () => void,
  options: StopSourceOptions = {}
): () => void {
  const starterGone = (): void => {
    if (options.keepsRunning?.()) return;
    void cleanup(0);
  };
  const stopWatchdog = startParentDeathWatchdog(() => {
    if (options.keepsRunning?.()) return;
    onOrphan?.();
    void cleanup(0);
  });
  process.on("SIGINT", () => void cleanup(0));
  process.on("SIGTERM", () => void cleanup(0));
  if ((options.env ?? process.env).MOKUN_STOP_ON_STDIN_EOF === "1") {
    const stdin = options.stdin ?? process.stdin;
    stdin.on("end", starterGone);
    stdin.on("close", starterGone);
    stdin.on("error", starterGone);
    stdin.resume();
  }
  return stopWatchdog;
}
