// ── A runtime that may outlive whoever reads it ────────────────────────────
// Its stderr is a pipe to the process that started it. Once that one is gone a write fails
// with EPIPE, which unhandled would end the runtime.
import { appendFileSync } from "node:fs";

import { noteSuppressedError } from "@mokun/runtime";

/** A broken stdout or stderr is nothing to report: there is nowhere left to report it. */
const ignoreBrokenPipe = (): void => {};

export function guardStdio(): void {
  for (const stream of [process.stdout, process.stderr]) {
    if (!stream.listeners("error").includes(ignoreBrokenPipe)) stream.on("error", ignoreBrokenPipe);
  }
}

/** From here on stderr goes to `file` instead of the starter's pipe. */
export function divertStderrToFile(file: string): void {
  let failed = false;
  process.stderr.write = (chunk: string | Uint8Array, ...rest: unknown[]) => {
    try {
      appendFileSync(
        file,
        `${new Date().toISOString()} pid=${process.pid} ${typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8")}`,
        {
          mode: 0o600
        }
      );
    } catch (error) {
      // Noting it writes to this same stream: only the first failure is noted.
      if (!failed) {
        failed = true;
        noteSuppressedError("runtime-stdio.divertStderrToFile", error, "best-effort");
      }
    }
    const done = rest.at(-1);
    if (typeof done === "function") (done as () => void)();
    return true;
  };
}
