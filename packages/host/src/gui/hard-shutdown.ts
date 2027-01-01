import { killAllShellTasks, noteSuppressedError } from "@mokun/runtime";

let started = false;
const syncHooks: Array<() => void> = [];

/** Register best-effort synchronous cleanup (e.g. lockfile removal). */
export function registerHardShutdownHook(hook: () => void): void {
  syncHooks.push(hook);
}

/** Format an error without triggering V8 stack serialization (can recurse). */
export function safeErrorMessage(err: unknown): string {
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  return String(err);
}

/** Frames of a crash worth a line each. @provenance cap */
const CRASH_FRAMES = 6;

/**
 * Where an error was raised, as plain lines. None for a stack overflow: its stack is the
 * overflow itself, and formatting it can overflow again.
 */
export function crashFrames(err: unknown): string[] {
  if (!(err instanceof Error) || err instanceof RangeError) return [];
  const frames = (err.stack ?? "").split("\n").filter((line) => line.startsWith("    at "));
  return frames.slice(0, CRASH_FRAMES);
}

/**
 * Synchronous last-resort exit. Never passes Error objects to console.* —
 * formatting stacks inside uncaughtException / orphan handlers can recurse
 * forever and peg the CPU while blocking the event loop (including the parent
 * watchdog interval).
 */
export function hardShutdown(reason: string, exitCode = 1): never {
  if (!started) {
    started = true;
    try {
      process.stderr.write(`[gui-server] ${reason}\n`);
    } catch (error) {
      noteSuppressedError("hard-shutdown.hardShutdown#1", error);
    }
    for (const hook of syncHooks) {
      try {
        hook();
      } catch (error) {
        noteSuppressedError("hard-shutdown.hardShutdown#2", error);
      }
    }
    try {
      killAllShellTasks();
    } catch (error) {
      noteSuppressedError("hard-shutdown.hardShutdown#3", error);
    }
    // Exit self only. Never kill(-process.pid): if setpgid failed in the Swift
    // launcher the runtime may still share the app's process group and a group
    // kill would take down the GUI with us.
  }
  process.exit(exitCode);
}

/**
 * An uncaught exception leaves V8 in an undefined state: exit through `hardShutdown`
 * (never `console.error(err)`, which can recurse formatting the stack). A stray
 * rejection is logged and the process keeps serving.
 */
export function installCrashGuards(): void {
  process.on("uncaughtException", (err) => {
    const reason = `uncaughtException — shutting down: ${safeErrorMessage(err)}`;
    hardShutdown([reason, ...crashFrames(err)].join("\n"), 1);
  });
  process.on("unhandledRejection", (reason) => {
    console.error("[gui-server] unhandledRejection:", reason);
  });
}
