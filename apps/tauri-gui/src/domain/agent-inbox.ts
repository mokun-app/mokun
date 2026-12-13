/**
 * How the Agents page words finished runs: the Results inbox rows, the
 * editor's "Runs" panel, the sidebar badge and a grant's label. Pure over
 * the decoded facts (`domain/agents.ts`); which runs are unread, quiet or a
 * problem is the runtime's (`listAgentInbox`), never worked out here.
 */

import { uiText } from "../i18n/ui-text.js";
import type { BadgeTone } from "../ui/primitives/Badge.js";
import type {
  AgentDidNotRunView,
  AgentDiagnostic,
  AgentPendingView,
  AgentRunStatus,
  AgentRunView,
  AgentsStatusView,
  AgentView
} from "./agents.js";
import { formatLocale } from "./ui-locale.js";

export type AgentInboxFilter = "all" | "unread" | "problems";

export const INBOX_FILTERS: readonly AgentInboxFilter[] = ["all", "unread", "problems"];

/** The Agents row's sidebar badge: runs that wait for an answer plus unread results. */
export function agentsBadgeCount(
  status: Pick<AgentsStatusView, "waiting" | "unreadCount">
): number {
  return status.waiting.length + status.unreadCount;
}

/** The words for a grant: the runtime's label, else the rule itself. */
export function grantLabelOf(agent: Pick<AgentView, "grantLabels"> | null, rule: string): string {
  return agent?.grantLabels.find((entry) => entry.rule === rule)?.label ?? rule;
}

/** A waiting card's tool: the label a person reads, else the tool name. */
export function waitingToolText(waiting: { toolLabel?: string; toolName?: string }): string | null {
  return waiting.toolLabel ?? waiting.toolName ?? null;
}

export function runStatusText(status: AgentRunStatus): string {
  return uiText(`agents.inbox.status.${status}`);
}

export function runStatusTone(run: Pick<AgentRunView, "status" | "problem">): BadgeTone {
  if (run.problem || run.status === "failed") return "danger";
  if (run.status === "waiting") return "warning";
  if (run.status === "running") return "accent";
  if (run.status === "completed") return "success";
  return "muted";
}

/** "How it started" for a run: `@`, schedule, new files, Run now or test. */
export function runStartText(trigger: string): string {
  switch (trigger) {
    case "mention":
    case "schedule":
    case "folder":
    case "manual":
    case "test":
    case "external":
      return uiText(`agents.run.row.${trigger}`);
    default:
      return trigger;
  }
}

/** @provenance derived Milliseconds in a calendar day (24 × 60 × 60 × 1000). */
const DAY_MS = 86_400_000;

/** "14:31" for today, "Fri 14:31" within a week, else "8 Nov, 14:31". */
export function runWhenText(at: number, now: Date = new Date()): string {
  const when = new Date(at);
  const time = new Intl.DateTimeFormat(formatLocale, { hour: "numeric", minute: "2-digit" }).format(
    when
  );
  const dayStart = (date: Date): number =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((dayStart(now) - dayStart(when)) / DAY_MS);
  if (days <= 0) return time;
  const day =
    days < 7
      ? new Intl.DateTimeFormat(formatLocale, { weekday: "short" }).format(when)
      : new Intl.DateTimeFormat(formatLocale, { day: "numeric", month: "short" }).format(when);
  return uiText("agents.nextRun.on", { day, time });
}

/** "42 s" / "3 min" for a finished run; null while it runs or when the end is unknown. */
export function runDurationText(run: Pick<AgentRunView, "startedAt" | "endedAt">): string | null {
  if (run.endedAt === undefined || run.endedAt < run.startedAt) return null;
  const seconds = Math.max(1, Math.round((run.endedAt - run.startedAt) / 1000));
  const [unit, value] =
    seconds >= 3600
      ? (["hour", Math.round(seconds / 3600)] as const)
      : seconds >= 60
        ? (["minute", Math.round(seconds / 60)] as const)
        : (["second", seconds] as const);
  return new Intl.NumberFormat(formatLocale, {
    style: "unit",
    unit,
    unitDisplay: "narrow"
  }).format(value);
}

const DIAGNOSTIC_CODES = [
  "model_no_endpoint",
  "model_unreachable",
  "mcp_not_connected",
  "script_not_granted",
  "folder_missing",
  "folder_unreadable",
  "needs_trust",
  "agent_busy",
  "lane_busy",
  "missed",
  "start_failed"
] as const;
type DiagnosticCode = (typeof DIAGNOSTIC_CODES)[number];

function isDiagnosticCode(code: string): code is DiagnosticCode {
  return (DIAGNOSTIC_CODES as readonly string[]).includes(code);
}

/** A preflight fact in words ("Linear is not connected"); a code this client does not know reads as a generic sentence, never as the code. */
export function diagnosticText(diagnostic: AgentDiagnostic): string {
  if (!isDiagnosticCode(diagnostic.code)) return uiText("agents.diagnostic.unknown");
  // The runtime's own busy reason names no run: the sentence must not start with a gap.
  if (diagnostic.code === "agent_busy" && diagnostic.subject === "") {
    return uiText("agents.diagnostic.agentBusyHere");
  }
  return uiText(`agents.diagnostic.${diagnostic.code}`, { subject: diagnostic.subject });
}

/** A ledger reason (`code:subject; code:subject`, or a bare `agent_busy`) as facts. */
export function parseLedgerReason(reason: string): AgentDiagnostic[] {
  return reason
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .map((part) => {
      const colon = part.indexOf(":");
      return colon < 0
        ? { code: part, subject: "" }
        : { code: part.slice(0, colon).trim(), subject: part.slice(colon + 1).trim() };
    });
}

/** A ledger reason in words, joined; a code this client does not know reads generically, never raw. */
export function ledgerReasonText(reason: string): string {
  return parseLedgerReason(reason).map(diagnosticText).join(" ");
}

/** The prefix of a skipped record's `error` when its slot expired without running. */
const MISSED = "missed";

/** `missed` / `missed:<ledger reason>`: the slot was not made up; null for any other reason. */
export function missedText(reason: string): string | null {
  if (reason !== MISSED && !reason.startsWith(`${MISSED}:`)) return null;
  const cause = reason.slice(MISSED.length + 1).trim();
  return cause === ""
    ? uiText("agents.inbox.missed")
    : uiText("agents.inbox.missedBecause", { cause: ledgerReasonText(cause) });
}

/**
 * Whether a run has a chat to open. The wire says (`hasChat`); a runtime that does not send it
 * leaves skipped and blocked records, whose ids are synthetic, as the only ones without.
 */
export function runHasChat(run: Pick<AgentRunView, "status" | "hasChat">): boolean {
  return run.hasChat ?? (run.status !== "skipped" && run.status !== "blocked");
}

/** "Did not run at 08:00 — the model cannot be reached": an occurrence the runtime reports as not run. */
export function didNotRunText(didNotRun: AgentDidNotRunView, now?: Date): string {
  return uiText("agents.didNotRun.line", {
    time: runWhenText(didNotRun.at, now),
    reason: diagnosticText({ code: didNotRun.code, subject: didNotRun.subject ?? "" })
  });
}

/** "Due since 08:00 · waiting for the model · next try 08:07" for what has not started yet. */
export function pendingLineText(
  pending: readonly AgentPendingView[],
  now: Date = new Date()
): string | null {
  const [first, ...rest] = pending;
  if (!first) return null;
  const due = runWhenText(Date.parse(first.dueSince), now);
  const parts = [
    first.kind === "folder" && first.fileCount
      ? uiText("agents.pending.files", { time: due, count: first.fileCount })
      : uiText("agents.pending.due", { time: due }),
    ...(first.reason ? [ledgerReasonText(first.reason)] : []),
    uiText("agents.pending.nextTry", { time: runWhenText(Date.parse(first.nextAttemptAt), now) })
  ];
  const line = parts.join(" · ");
  return rest.length === 0
    ? line
    : uiText("agents.diagnostic.more", { text: line, count: rest.length });
}

/** Whether the problems say the agent's powers wait for the user's consent. */
export function needsTrustProblem(problems: readonly AgentDiagnostic[]): boolean {
  return problems.some((problem) => problem.code === "needs_trust");
}

/** A row's pill: the first problem in words, "(+N)" when there are more. */
export function diagnosticPillText(diagnostics: readonly AgentDiagnostic[]): string {
  const [first, ...rest] = diagnostics;
  if (!first) return "";
  const text = diagnosticText(first);
  return rest.length === 0 ? text : uiText("agents.diagnostic.more", { text, count: rest.length });
}

/** The last path segment of a library ref (`library/agent-runs/x/note.md` → `note.md`). */
export function libraryFileName(ref: string): string {
  return (
    ref
      .split(/[\\/]/)
      .filter((part) => part.length > 0)
      .pop() ?? ref
  );
}

/**
 * Why a run is a problem, in words: the blocked preflight's facts (else the
 * runtime's reason) and a delivery that failed.
 */
export function runProblemParts(
  run: Pick<AgentRunView, "reason" | "problems" | "deliveryError">
): string[] {
  const parts: string[] = [];
  if (run.problems && run.problems.length > 0) parts.push(...run.problems.map(diagnosticText));
  else if (run.reason) {
    parts.push(
      run.reason === "queue_removed"
        ? uiText("agents.inbox.queueRemoved")
        : (missedText(run.reason) ?? run.reason)
    );
  }
  if (run.deliveryError && run.deliveryError !== run.reason) {
    parts.push(uiText("agents.inbox.deliveryFailed", { error: run.deliveryError }));
  }
  return parts;
}

/** The line under a run: how it started, when, how long, and why it did not finish. */
export function runDetailText(
  run: Pick<
    AgentRunView,
    | "trigger"
    | "startedAt"
    | "endedAt"
    | "reason"
    | "quiet"
    | "skipCount"
    | "problems"
    | "deliveryError"
    | "deliveredFile"
  >,
  now?: Date
): string {
  const parts = [runStartText(run.trigger), runWhenText(run.startedAt, now)];
  if (run.skipCount && run.skipCount > 1) {
    parts.push(uiText("agents.inbox.skipCount", { count: run.skipCount }));
  }
  const duration = runDurationText(run);
  if (duration) parts.push(duration);
  if (run.quiet) parts.push(uiText("agents.inbox.quiet"));
  parts.push(...runProblemParts(run));
  if (run.deliveredFile) {
    parts.push(uiText("agents.inbox.savedFile", { file: libraryFileName(run.deliveredFile) }));
  }
  return parts.join(" · ");
}
