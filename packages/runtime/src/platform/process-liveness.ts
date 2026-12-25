import { execFile } from "node:child_process";
import os from "node:os";
import { promisify } from "node:util";

import { noteSuppressedError } from "../utils/unknown-error.js";

/** True while `pid` answers signal 0 (alive, possibly owned by someone else). */
export function processIsAlive(pid: number): boolean {
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: alive, owned by someone else.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Start time (epoch ms) of this process, read once at load. `uptime()` does
 * not count the time the machine slept, so deriving it from the clock later
 * would drift forward by every sleep and make a live run look like another
 * process' (`settleOrphans`).
 */
const OWN_STARTED_AT = Math.round(Date.now() - process.uptime() * 1000);

export function ownProcessStartedAt(): number {
  return OWN_STARTED_AT;
}

/** Epoch ms the machine booted (a run older than this cannot be alive). */
export function bootedAt(now: number = Date.now()): number {
  return Math.round(now - os.uptime() * 1000);
}

/**
 * Longest wait for `ps` to name a process' start time. It answers in
 * milliseconds; a stuck one must not hold up the scheduler's tick.
 * @provenance design Far above a healthy `ps` (a few ms), far below the 30 s tick.
 */
const PS_TIMEOUT_MS = 2000;

const execFileAsync = promisify(execFile);

/**
 * Start time (epoch ms) of a live process, to tell it from another process that
 * got the same pid later. Undefined when it cannot be read (no `ps`, Windows,
 * timeout). Asynchronous: the scheduler tick never blocks on `ps`.
 */
export async function processStartedAt(pid: number): Promise<number | undefined> {
  if (pid === process.pid) return ownProcessStartedAt();
  if (process.platform === "win32") return undefined;
  try {
    const { stdout } = await execFileAsync("ps", ["-o", "lstart=", "-p", String(pid)], {
      encoding: "utf8",
      timeout: PS_TIMEOUT_MS
    });
    const at = Date.parse(stdout.trim());
    return Number.isFinite(at) ? at : undefined;
  } catch (error) {
    noteSuppressedError("process-liveness.startedAt", error, "probe");
    return undefined;
  }
}
