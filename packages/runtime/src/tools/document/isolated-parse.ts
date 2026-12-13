/**
 * Runs a synchronous third-party parser of untrusted bytes off the runtime
 * thread, under a hard deadline. A parser that loops on a crafted file would
 * freeze the whole runtime; here the worker is terminated instead and the
 * caller gets a `ParseIsolationError` it degrades to a readable note.
 *
 * The worker is an eval'd CommonJS script, so it needs no bundled entry file:
 * it receives `workerData`, `require`s what it needs by absolute path and posts
 * exactly one message, `{ ok: true, value }` or `{ ok: false, error }`.
 */

import { Worker } from "node:worker_threads";

import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

export class ParseIsolationError extends Error {
  constructor(
    readonly reason: "deadline" | "crashed",
    detail: string
  ) {
    super(detail);
    this.name = "ParseIsolationError";
  }
}

type WorkerReply = { ok: true; value: unknown } | { ok: false; error: string };

/** Resolves with the worker's value; rejects with the parser's own error, or `ParseIsolationError` when it was killed or died. */
export function runIsolatedParse<T>(
  source: string,
  workerData: unknown,
  deadlineMs: number
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let worker: Worker;
    const finish = (settle: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker
        .terminate()
        .catch((error) => noteSuppressedError("isolated-parse.terminate", error, "best-effort"));
      settle();
    };
    const timer = setTimeout(
      () =>
        finish(() =>
          reject(
            new ParseIsolationError("deadline", `parser did not return within ${deadlineMs}ms`)
          )
        ),
      deadlineMs
    );
    timer.unref();
    try {
      worker = new Worker(source, { eval: true, workerData });
    } catch (error) {
      clearTimeout(timer);
      reject(new ParseIsolationError("crashed", unknownErrorMessage(error)));
      return;
    }
    worker.once("message", (reply: WorkerReply) =>
      finish(() => (reply.ok ? resolve(reply.value as T) : reject(new Error(reply.error))))
    );
    worker.once("error", (error) =>
      finish(() => reject(new ParseIsolationError("crashed", unknownErrorMessage(error))))
    );
    worker.once("exit", (code) =>
      finish(() =>
        reject(new ParseIsolationError("crashed", `parser exited without a result (code ${code})`))
      )
    );
  });
}
