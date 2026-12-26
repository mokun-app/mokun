/**
 * `evaluateInPage`: run an expression in the page for the agent's `evaluate`
 * action (execution, not observation).
 */

import type { CDPSession } from "playwright";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { asRecord } from "../../utils/unknown-record.js";
import { paneDeadlineMs } from "./browser-pane-deadline.js";

/**
 * Budget of an agent-written script (developer mode): the script sets its own duration, so there is no latency to learn.
 * @provenance cap
 */
export const BROWSER_PANE_EVALUATE_TIMEOUT_MS = 5_000;

export interface BrowserPaneEvaluateResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

function exceptionDetailsText(details: unknown): string {
  const record = asRecord(details) ?? {};
  const exception = asRecord(record.exception);
  if (exception && typeof exception.description === "string" && exception.description) {
    return exception.description;
  }
  return typeof record.text === "string" && record.text ? record.text : "The expression failed.";
}

/**
 * The value behind an evaluate result. REPL mode hands back a promise the
 * script returned without settling it, so an object result is read through
 * `callFunctionOn`, which awaits; primitives arrive by value.
 */
async function settledValue(cdp: CDPSession, result: unknown): Promise<BrowserPaneEvaluateResult> {
  const remote = asRecord(result) ?? {};
  if (typeof remote.objectId !== "string") return { ok: true, value: remote.value };
  const settled = asRecord(
    await cdp.send("Runtime.callFunctionOn", {
      objectId: remote.objectId,
      functionDeclaration: "function () { return this; }",
      returnByValue: true,
      awaitPromise: true
    })
  );
  if (settled?.exceptionDetails) {
    return { ok: false, error: exceptionDetailsText(settled.exceptionDetails) };
  }
  return { ok: true, value: asRecord(settled?.result)?.value };
}

/** Resolves to `undefined` after `ms`; `cancel` drops the timer. */
function wallClock(ms: number): { elapsed: Promise<undefined>; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const elapsed = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
    timer.unref?.();
  });
  return { elapsed, cancel: () => clearTimeout(timer) };
}

/**
 * Run a script in the page's main world; a rejected or throwing script reads as
 * `error`. REPL mode lets one call redeclare what an earlier call declared with
 * `const` / `let`, allows top-level `await`, and answers the completion value
 * of a statement list. The CDP `timeout` bounds synchronous run time only, so
 * the whole call — including awaiting a returned promise — also has a wall-clock
 * deadline; a promise that never settles is abandoned and answered as a failure.
 */
export async function evaluateInPage(
  cdp: CDPSession,
  expression: string,
  options: { timeoutMs?: number; deadlineMs?: number } = {}
): Promise<BrowserPaneEvaluateResult> {
  const timeoutMs = Math.max(1, options.timeoutMs ?? BROWSER_PANE_EVALUATE_TIMEOUT_MS);
  const deadlineMs = Math.max(1, options.deadlineMs ?? paneDeadlineMs("read"));
  const clock = wallClock(deadlineMs);
  const run = (async (): Promise<BrowserPaneEvaluateResult> => {
    const result = await cdp.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      replMode: true,
      allowUnsafeEvalBlockedByCSP: true,
      timeout: timeoutMs
    });
    const record = asRecord(result) ?? {};
    if (record.exceptionDetails) {
      return { ok: false, error: exceptionDetailsText(record.exceptionDetails) };
    }
    return await settledValue(cdp, record.result);
  })().catch((error: unknown): BrowserPaneEvaluateResult => ({
    ok: false,
    error: unknownErrorMessage(error)
  }));
  try {
    const finished = await Promise.race([run, clock.elapsed]);
    if (finished) return finished;
    return {
      ok: false,
      error: `The script did not finish within ${Math.max(1, Math.round(deadlineMs / 1_000))} s (a promise that never settles, a pending dialog, or a loop). Return a value that does not wait on it.`
    };
  } finally {
    clock.cancel();
  }
}
