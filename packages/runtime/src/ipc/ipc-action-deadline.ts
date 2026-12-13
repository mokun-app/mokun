/**
 * Deadlines and caller-abort for `/api/action`.
 *
 * Every action runs under an AbortSignal that fires when the client
 * disconnects (it gave up: transport timeout, app quit) or when the action
 * outlives its server deadline. The rule, from the reference app's archive /
 * permission RCAs: **a mutation never starts after the caller gave up.** The
 * router refuses to dispatch an already-aborted action, and long actions
 * check the signal at their point of no return (`sendMessage` right before it
 * admits). An action already past that point finishes — its outcome is then
 * unknown to the caller, which is why `sendMessage` is idempotent on
 * `clientMessageId` instead of being retried blindly.
 *
 * The deadline sits just under the clients' own transport timeout, so a slow
 * action answers with a structured 504 ("outcome unknown") instead of a bare
 * client-side timeout.
 */

/** Below the Mac (`URLSession` 120 s) and Tauri (reqwest 120 s) action timeouts. */
export const IPC_ACTION_DEADLINE_MS = 110_000; // @provenance derived

/**
 * Control-lane actions are synchronous state flips the user is waiting on
 * (Stop, an approval, an answer). Clients send them over their own connection
 * pool so they never queue behind slow actions; the server holds them to a
 * short deadline of their own.
 */
export const IPC_CONTROL_ACTION_DEADLINE_MS = 10_000;

/**
 * Mirrored in `contracts/ipc-control-lane-methods.json`, which the Mac and
 * iOS clients assert against (their control `URLSession`).
 */
export const IPC_CONTROL_LANE_METHODS: ReadonlySet<string> = new Set([
  "cancel",
  "resolvePermission",
  "resolveUserInput",
  "steerComposerQueue",
  "clearComposerQueue"
]);

export function resolveIpcActionDeadlineMs(method: string): number {
  return IPC_CONTROL_LANE_METHODS.has(method)
    ? IPC_CONTROL_ACTION_DEADLINE_MS
    : IPC_ACTION_DEADLINE_MS;
}

export type IpcActionAbortCause = "client_disconnected" | "deadline";

export class IpcActionAbortedError extends Error {
  constructor(
    readonly method: string,
    readonly abortCause: IpcActionAbortCause
  ) {
    super(
      abortCause === "deadline"
        ? `${method} exceeded its server deadline; it may still complete (outcome unknown)`
        : `${method} was abandoned by its caller before it ran`
    );
    this.name = "IpcActionAbortedError";
  }
}

/** Call at an action's point of no return: no mutation after the caller gave up. */
export function throwIfIpcActionAborted(signal: AbortSignal | undefined, method: string): void {
  if (!signal?.aborted) return;
  const reason: unknown = signal.reason;
  if (reason instanceof IpcActionAbortedError) throw reason;
  throw new IpcActionAbortedError(method, "client_disconnected");
}
