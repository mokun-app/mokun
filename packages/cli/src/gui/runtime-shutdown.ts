import { noteSuppressedError } from "@mokun/runtime";

import { hardShutdown } from "./hard-shutdown.js";

export type ShutdownStep = readonly [site: string, run: () => unknown];

export interface ShutdownOptions {
  /** How long teardown may take before the process is cut off (default 3 s). */
  deadlineMs?: number;
  /** Test seam — production calls `process.exit`. */
  exit?: (code: number) => never;
  /** Test seam — production uses `hardShutdown`. */
  cutOff?: (reason: string, code: number) => never;
}

/** Start one step; a throw or rejection is noted and never stops its neighbours. */
function settleStep([site, run]: ShutdownStep): Promise<void> {
  try {
    return Promise.resolve(run()).then(
      () => undefined,
      (error: unknown) => noteSuppressedError(`gui-server.shutdown.${site}`, error, "best-effort")
    );
  } catch (error) {
    noteSuppressedError(`gui-server.shutdown.${site}`, error, "best-effort");
    return Promise.resolve();
  }
}

/**
 * Tear the runtime down and ALWAYS exit: phases run in order, the steps of a
 * phase start in order and settle together, and a step that throws or never
 * settles cannot keep the process alive — the deadline cuts it off through the
 * hard-shutdown path (lease removal, shell tasks) with the same exit code.
 */
export async function runShutdown(
  exitCode: number,
  phases: readonly (readonly ShutdownStep[])[],
  options: ShutdownOptions = {}
): Promise<void> {
  const exit = options.exit ?? ((code: number) => process.exit(code));
  const cutOff = options.cutOff ?? hardShutdown;
  const deadline = setTimeout(
    () => cutOff("shutdown deadline passed — cutting teardown off", exitCode),
    options.deadlineMs ?? 3_000
  );
  deadline.unref?.();
  try {
    for (const phase of phases) await Promise.all(phase.map(settleStep));
  } finally {
    clearTimeout(deadline);
    exit(exitCode);
  }
}
