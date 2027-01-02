// Ctrl+C, a CI job that is cancelled, or a reader that left (`| head -1`): the run ends as it does
// by Stop, so its commands end with it and the chat is saved, and then the process ends.

import { constants } from "node:os";

const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
type StopReason = (typeof STOP_SIGNALS)[number] | "SIGPIPE";

export interface ExecStop {
  /** Aborted by the first signal. */
  readonly signal: AbortSignal;
  /** What a shell reports for a process that signal ended; undefined while nothing asked to stop. */
  exitCode(): number | undefined;
  /** Ends the watch; the caller sees a process that ended by the signal it got. */
  release(): void;
}

interface StopSource {
  on(event: string, listener: () => void): unknown;
  removeListener(event: string, listener: () => void): unknown;
}

/** `force` runs when it is asked a second time; a third time the signal acts on its own. */
export function watchExecStop(
  force: () => void,
  source: StopSource = process,
  stdout: StopSource = process.stdout,
  endBy: (name: NodeJS.Signals) => void = (name) => void process.kill(process.pid, name)
): ExecStop {
  const controller = new AbortController();
  let reason: StopReason | undefined;
  const ask = (name: StopReason): void => {
    if (!reason) {
      reason = name;
      controller.abort();
    } else if (name !== "SIGPIPE") {
      unwatch();
      force();
    }
  };
  const listeners = STOP_SIGNALS.map((name) => [name, () => ask(name)] as const);
  const unwatch = (): void => {
    for (const [name, listener] of listeners) source.removeListener(name, listener);
  };
  for (const [name, listener] of listeners) source.on(name, listener);
  // Stays: a write to the closed pipe can fail as late as the last line.
  stdout.on("error", () => ask("SIGPIPE"));
  return {
    signal: controller.signal,
    exitCode: () => (reason ? 128 + (constants.signals[reason] ?? 0) : undefined),
    release: () => {
      unwatch();
      const got = reason;
      // A shell ends its loop only when the program died by Ctrl+C, not when it exited after it.
      if (got && got !== "SIGPIPE") source.on("exit", () => endBy(got));
    }
  };
}
