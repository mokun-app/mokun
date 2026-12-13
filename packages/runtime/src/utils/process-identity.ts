import { execFile, execFileSync } from "node:child_process";

import { noteSuppressedError } from "./unknown-error.js";

/**
 * Deadline of the `ps -o lstart=` probe that tells a live process from a recycled PID; it only
 * bounds a hung `ps`.
 * @provenance cap
 */
const PS_START_TIME_TIMEOUT_MS = 2000;

/**
 * Read a process's start time (`ps -o lstart=`) as an opaque string. Two calls
 * naming the same live process return the same value; after a PID is recycled
 * the value changes, which is how we detect PID reuse before ever sending a
 * signal. Returns undefined when `ps` is unavailable or the process is gone.
 */
export function readPidStartTime(pid: number): string | undefined {
  try {
    const out = execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], {
      encoding: "utf-8",
      timeout: PS_START_TIME_TIMEOUT_MS
    });
    const trimmed = out.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  } catch (error) {
    noteSuppressedError("process-identity.readPidStartTime", error, "probe");
    return undefined;
  }
}

/** `readPidStartTime` without blocking the event loop (same string, same failure → undefined). */
export function readPidStartTimeAsync(pid: number): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      "ps",
      ["-o", "lstart=", "-p", String(pid)],
      { encoding: "utf-8", timeout: PS_START_TIME_TIMEOUT_MS },
      (error, out) => {
        if (error) noteSuppressedError("process-identity.readPidStartTimeAsync", error, "probe");
        const trimmed = error ? "" : out.trim();
        resolve(trimmed.length > 0 ? trimmed : undefined);
      }
    );
  });
}

/** Whether a process with this id exists (signal 0; EPERM = another user's process). */
export function isPidRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}
