/**
 * What every agent route helper shares: the executor over `ChatStore.executeRaw`,
 * the `{ ok }` result shape and how a failed outcome reads (a failed call is a
 * message, never a throw).
 */

import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { diagnosticText } from "../domain/agent-inbox.js";
import { readDiagnostics, type AgentDiagnostic } from "../domain/agents.js";
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";

export type AgentsExecutor = (
  method: string,
  params?: unknown,
  options?: { sessionId?: string }
) => Promise<ExecuteOutcome>;

export type AgentsResult<T> =
  | { ok: true; value: T }
  /**
   * `problems`: the facts that stopped an unattended start (`runAgent`), for a client that acts on one.
   * `errorCode`: why a precondition refused the call (`wrong_runtime`, `agent_changed`, `agent_exists`).
   */
  | { ok: false; error: string; problems?: AgentDiagnostic[]; errorCode?: AgentErrorCode };

/** The refusal codes of `runAgent`, `resolveAgentLink`, `saveAgent` and `moveAgent`; one this client does not know is dropped. */
export type AgentErrorCode =
  | "wrong_runtime"
  | "agent_changed"
  | "agent_exists"
  | AgentHomeRefusal
  | AgentMoveRefusal;

/** Why a home project was refused by `saveAgent` or `moveAgent`. */
export type AgentHomeRefusal = "project_not_found" | "project_archived" | "project_design";

/** Why `moveAgent` changed nothing, besides the home refusals. */
export type AgentMoveRefusal =
  | "agent_not_found"
  | "agent_running"
  | "same_home"
  | "needs_trust"
  | "callable_needs_no_project";

const ERROR_CODES: ReadonlySet<string> = new Set([
  "wrong_runtime",
  "agent_changed",
  "agent_exists",
  "project_not_found",
  "project_archived",
  "project_design",
  "agent_not_found",
  "agent_running",
  "same_home",
  "needs_trust",
  "callable_needs_no_project"
]);

/** The `errorCode` of a failed result, when it is one this client acts on. */
export function errorCodeOf(outcome: ExecuteOutcome): AgentErrorCode | undefined {
  if (outcome.kind !== "ok" || !isRecord(outcome.result)) return undefined;
  const code = outcome.result.errorCode;
  return typeof code === "string" && ERROR_CODES.has(code) ? (code as AgentErrorCode) : undefined;
}

/** A machine string (`stale_ask`, `blocked: model_unreachable:x`) is no reason a person can read. */
const MACHINE_REASON = /^(blocked:|[a-z][a-z0-9]*(_[a-z0-9]+)+(:|$))/;

/** What failed, then the runtime's reason when it is one a person can read. */
function withReason(fallback: string, reason: string): string {
  const text = reason.trim();
  return text.length === 0 || MACHINE_REASON.test(text)
    ? fallback
    : uiText("agents.errors.withReason", { what: fallback, reason: text });
}

/** The `error` text of a failed route result: what failed plus the reason it gave. */
export function resultError(result: Record<string, unknown>, fallback: string): string {
  return typeof result.error === "string" ? withReason(fallback, result.error) : fallback;
}

/** The message of a failed outcome (transport error or `success: false`), null when it went through. */
export function failure(outcome: ExecuteOutcome, fallback: string): string | null {
  if (outcome.kind !== "ok") return withReason(fallback, outcome.message);
  const result = outcome.result;
  if (isRecord(result) && result.success === false) return resultError(result, fallback);
  return null;
}

/**
 * A refused `runAgent`: the `blocked.problems` in words (never the codes), else
 * the generic reading of `failure`. `problems` rides along for a caller that
 * acts on one (a link to an untrusted agent offers "Review and trust").
 */
export function runRefusal(
  outcome: ExecuteOutcome,
  fallback: string
): { error: string; problems: AgentDiagnostic[] } | null {
  const error = failure(outcome, fallback);
  if (error === null) return null;
  const result = outcome.kind === "ok" ? outcome.result : null;
  const blocked = isRecord(result) && isRecord(result.blocked) ? result.blocked : null;
  const problems = blocked ? readDiagnostics(blocked.problems) : [];
  if (problems.length === 0) return { error, problems };
  return {
    error: [fallback, ...problems.map(diagnosticText)].join(" "),
    problems
  };
}

export function projectParam(projectId: string | null): { projectId?: string } {
  return projectId ? { projectId } : {};
}

/**
 * The home of a request: a string names that project, `null` the chats without a project, and
 * `undefined` leaves it out — the project on screen.
 */
export function homeParam(projectId: string | null | undefined): { projectId?: string | null } {
  return projectId === undefined ? {} : { projectId };
}
