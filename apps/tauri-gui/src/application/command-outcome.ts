/**
 * The settled answer of a runtime command as a user action sees it. A
 * transport or envelope error and an ok envelope whose result says
 * `{ success: false }` are all refusals: the action did not happen, and the
 * caller must not show it as done. `unknown` marks a transport error, where
 * the runtime may still have acted (a send that timed out).
 */

import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { isRecord } from "../domain/is-record.js";

export type CommandOutcome =
  | { kind: "done"; result: unknown }
  /** `cause` is the runtime's machine-readable one; `reason` is for people. */
  | { kind: "refused"; reason: string; unknown: boolean; cause?: string };

export class CommandRefusedError extends Error {
  readonly unknown: boolean;
  constructor(refused: Extract<CommandOutcome, { kind: "refused" }>) {
    super(refused.reason);
    this.name = "CommandRefusedError";
    this.unknown = refused.unknown;
  }
}

function refusalReason(result: Record<string, unknown>): string {
  for (const key of ["reason", "error", "message"] as const) {
    const value = result[key];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return "";
}

export function commandOutcomeOf(outcome: ExecuteOutcome): CommandOutcome {
  if (outcome.kind === "transportError") {
    return { kind: "refused", reason: outcome.message, unknown: true };
  }
  if (outcome.kind === "envelopeError") {
    const cause = outcome.reason === undefined ? {} : { cause: outcome.reason };
    return { kind: "refused", reason: outcome.message, unknown: false, ...cause };
  }
  if (isRecord(outcome.result) && outcome.result.success === false) {
    return { kind: "refused", reason: refusalReason(outcome.result), unknown: false };
  }
  return { kind: "done", result: outcome.result };
}

/** The result of a done command; a refusal throws `CommandRefusedError`. */
export function requireDone(outcome: CommandOutcome): unknown {
  if (outcome.kind === "refused") throw new CommandRefusedError(outcome);
  return outcome.result;
}

/** Why a runtime call did not return a result: the runtime's own message, else `fallback`. */
export function outcomeFailureMessage(outcome: ExecuteOutcome, fallback: string): string {
  return outcome.kind === "ok" ? fallback : outcome.message;
}
