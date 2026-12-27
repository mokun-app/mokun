// Parent-death watchdog for the GUI runtime.
//
// macOS has no PR_SET_PDEATHSIG, and Windows notifies nobody either, so a child
// process is NOT told when its parent dies abruptly (SIGKILL from Xcode's Stop
// button, Force-Quit, a crash). The runtime then keeps running forever — its event loop (file watchers, MCP subprocesses, timers) spins with
// no consumer, pegging the CPU. This watchdog polls the parent and triggers a
// clean shutdown the moment it detects the parent is gone.

import { processIsAlive } from "@mokun/runtime";

export interface ParentWatchdogOptions {
  /** Test seam — production reads `MOKUN_PARENT_PID`. Explicit parent pid to watch (Swift passes its own pid via MOKUN_PARENT_PID). */
  parentPid?: number;
  /** Poll cadence. Defaults to 2s — cheap and responsive enough. */
  intervalMs?: number;
  /** Injectable for tests. */
  now?: () => number;
  /** Test seam — production reads `process.ppid`. Injectable for tests. Defaults to `() => process.ppid`. */
  getPpid?: () => number;
  /** Test seam for the platform and the liveness probe. */
  probes?: OrphanProbes;
}

export interface OrphanProbes {
  platform?: NodeJS.Platform;
  isAlive?: (pid: number) => boolean;
}

/**
 * Decide whether the runtime has been orphaned. Returns true when either:
 *  - the explicitly tracked parent pid is no longer alive, or
 *  - the process has been reparented to init/launchd (ppid === 1).
 *
 * Windows never reparents: `ppid` keeps naming a dead parent, so only the
 * liveness of the tracked process can tell.
 */
export function isOrphaned(
  currentPpid: number,
  trackedParentPid?: number,
  probes: OrphanProbes = {}
): boolean {
  if (currentPpid === 1) return true;
  const { platform = process.platform, isAlive = processIsAlive } = probes;
  if (trackedParentPid && trackedParentPid > 1) {
    // A POSIX kernel that still lists the tracked parent as our parent is
    // trusted even when kill(0) fails (sandbox / permission quirks on macOS).
    if (platform !== "win32" && currentPpid === trackedParentPid) return false;
    if (!isAlive(trackedParentPid)) return true;
  }
  return false;
}

/**
 * Start watching for parent death. Calls `onParentDeath` exactly once when the
 * runtime is detected as orphaned, then stops polling. Returns a disposer.
 */
export function startParentDeathWatchdog(
  onParentDeath: () => void,
  options: ParentWatchdogOptions = {}
): () => void {
  const intervalMs = Math.max(250, options.intervalMs ?? 2_000);
  const trackedParentPid = options.parentPid ?? parseParentPidEnv(process.env.MOKUN_PARENT_PID);
  const getPpid = options.getPpid ?? (() => process.ppid);

  let fired = false;
  const fire = (timer: ReturnType<typeof setInterval>): void => {
    if (fired) return;
    fired = true;
    clearInterval(timer);
    onParentDeath();
  };

  const check = (timer: ReturnType<typeof setInterval>): void => {
    if (isOrphaned(getPpid(), trackedParentPid, options.probes)) fire(timer);
  };

  const timer = setInterval(() => check(timer), intervalMs);
  // Don't keep the event loop alive solely for the watchdog.
  timer.unref?.();

  // If we're already reparented to launchd (ppid === 1), don't wait for the
  // first interval tick — the event loop may never reach timers if we're stuck
  // in a fatal error spin.
  check(timer);

  return () => {
    fired = true;
    clearInterval(timer);
  };
}

export function parseParentPidEnv(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const pid = Number.parseInt(raw, 10);
  return Number.isFinite(pid) && pid > 1 ? pid : undefined;
}
