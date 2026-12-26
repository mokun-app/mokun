/**
 * Lower clamp of a wait the model sets itself; the tool card states it.
 * @provenance contract
 */
export const MIN_STARTUP_WAIT_MS = 100;

/**
 * The longest a call may hold the turn, and the wait before any run of a kind
 * was seen.
 * @provenance cap
 */
export const MAX_STARTUP_WAIT_MS = 120_000;

/**
 * Model-facing `startup_wait_ms` description. The default is learned, so only
 * the clamp range is a number.
 */
export function describeShellStartupWaitParam(): string {
  return (
    `Optional foreground wait before auto-backgrounding (${MIN_STARTUP_WAIT_MS}-${MAX_STARTUP_WAIT_MS} ms). ` +
    "Default: the maximum when timeout_ms is set (the command ends by then or is killed), else how long earlier commands of the same kind took on this machine, up to the maximum until that is known."
  );
}
