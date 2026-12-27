/**
 * Puts the runtime's sentences beside the codes of the agents wire, in one
 * language. Every place a problem or a row status reaches a client passes
 * through here; the stored facts never carry text. Re-applying it for another
 * language replaces the sentences, also on a companion's redacted copy.
 */

import type { AgentRowStatus } from "../../display-catalog/agent-diagnostic-text-types.js";
import { isRecord } from "../../utils/unknown-record.js";
import {
  diagnosticText,
  reasonText,
  runReasonKey,
  runReasonText,
  statusLabel,
  type RunReasonFacts
} from "./diagnostic-text.js";
import { triggerProblemText, type TriggerProblem } from "./trigger-diagnostic-text.js";

type Wire = Record<string, unknown>;

/** A `{ code, subject }` fact with its sentences. */
function fact(value: unknown, locale: unknown): unknown {
  if (!isRecord(value) || typeof value.code !== "string") return value;
  const subject = typeof value.subject === "string" ? value.subject : undefined;
  return { ...value, ...diagnosticText(value.code, subject, locale) };
}

const facts = (value: unknown, locale: unknown): unknown =>
  Array.isArray(value) ? value.map((entry) => fact(entry, locale)) : value;

function withReason(value: Wire, sentences: ReturnType<typeof runReasonText>): Wire {
  const { reasonText: _text, reasonTextShort: _short, ...rest } = value;
  return {
    ...rest,
    ...(sentences?.text !== undefined ? { reasonText: sentences.text } : {}),
    ...(sentences?.textShort !== undefined ? { reasonTextShort: sentences.textShort } : {})
  };
}

function pendingEntry(value: unknown, locale: unknown): unknown {
  if (!isRecord(value) || typeof value.reason !== "string") return value;
  return withReason(value, reasonText(value.reason, locale));
}

/** An agent row of `listAgents` or of the status. */
function agentRow(value: unknown, locale: unknown): unknown {
  if (!isRecord(value)) return value;
  const next: Wire = { ...value };
  if ("diagnostics" in next) next.diagnostics = facts(next.diagnostics, locale);
  if ("didNotRun" in next) next.didNotRun = fact(next.didNotRun, locale);
  if (Array.isArray(next.pending)) {
    next.pending = next.pending.map((entry) => pendingEntry(entry, locale));
  }
  if (typeof next.status === "string") {
    next.statusLabel = statusLabel(next.status as AgentRowStatus, locale);
  }
  return next;
}

/** A run row of `listAgentRuns` or `listAgentInbox`. */
function runRow(value: unknown, locale: unknown): unknown {
  if (!isRecord(value)) return value;
  const run = value as RunReasonFacts & { error?: string };
  const said = { ...run, reason: run.reason ?? run.error };
  const key = runReasonKey(said);
  const next = {
    ...withReason(value, runReasonText(said, locale)),
    ...(key === undefined ? {} : { reasonKey: key })
  };
  return "problems" in next ? { ...next, problems: facts(next.problems, locale) } : next;
}

const list = (value: unknown, map: (item: unknown, locale: unknown) => unknown, locale: unknown) =>
  Array.isArray(value) ? value.map((item) => map(item, locale)) : value;

/** The agents status (state field and `getAgentsStatus`). */
export function withAgentsStatusText<Status extends object>(
  status: Status,
  locale: unknown
): Status {
  const wire = status as Wire;
  return {
    ...status,
    agents: list(wire.agents, agentRow, locale),
    ...(Array.isArray(wire.triggerDiagnostics)
      ? { triggerDiagnostics: list(wire.triggerDiagnostics, triggerDiagnostic, locale) }
      : {})
  };
}

/** A refused start: its problems worded, and `error` the same sentences in one line. */
function blockedRun(result: Wire, locale: unknown): unknown {
  if (!isRecord(result.blocked) || !Array.isArray(result.blocked.problems)) return result;
  const problems = result.blocked.problems.map((entry) => fact(entry, locale));
  const error = problems
    .flatMap((entry) => (isRecord(entry) && typeof entry.text === "string" ? [entry.text] : []))
    .join(" ");
  return {
    ...result,
    ...(error ? { error } : {}),
    blocked: { ...result.blocked, problems }
  };
}

/** A trigger diagnostic's `message` from its facts; a redacted (empty) one stays empty. */
function triggerDiagnostic(value: unknown, locale: unknown): unknown {
  if (!isRecord(value) || typeof value.code !== "string" || !value.message) return value;
  const problem = value as unknown as TriggerProblem;
  return { ...value, message: triggerProblemText(problem, locale) };
}

/** The methods whose results carry codes a client reads as sentences. */
export function withAgentWireText(method: string, result: unknown, locale: unknown): unknown {
  if (!isRecord(result)) return result;
  switch (method) {
    case "listAgents":
      return { ...result, agents: list(result.agents, agentRow, locale) };
    case "getAgentsStatus":
      return withAgentsStatusText(result, locale);
    case "listAgentRuns":
    case "listAgentInbox":
      return { ...result, runs: list(result.runs, runRow, locale) };
    case "checkAgent":
      return "problems" in result
        ? { ...result, problems: facts(result.problems, locale) }
        : result;
    case "runAgent":
      return blockedRun(result, locale);
    default:
      return result;
  }
}
