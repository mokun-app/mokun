/**
 * Append-only provider usage ledger.
 *
 * Honesty: tokens only when the host reported them; USD from the host's
 * `usage.cost` when it sent one, else a models.dev list-price estimate for a
 * hosted endpoint, flagged `costEstimated` (`models/usage-cost-estimate.ts`)
 * — never for a local endpoint. Incomplete sessions omit totals rather
 * than invent them.
 *
 * Persistence extends the existing session events JSONL
 * (`resolveSessionEventsPath`) — tagged `kind: "usage"`. `task-budget.ts`
 * stays the this-submit meter. Do not mint `usage-policy.ts`.
 */

import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { resolveSessionEventsPath, isValidSessionId } from "../../chat/session-id.js";
import { getSessionsDir } from "../session/session-store.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** Host-reported fields for one provider response. Absent keys were not sent. */
export interface ProviderUsageReport {
  /** Total prompt tokens (cache reads + writes included — `provider/provider-usage.ts`). */
  promptTokens?: number;
  completionTokens?: number;
  /** Prompt-cache reads (subset of `promptTokens`). */
  cachedTokens?: number;
  /** Prompt-cache writes (subset of `promptTokens`). */
  cacheWriteTokens?: number;
  /** Reasoning tokens (subset of `completionTokens`). */
  reasoningTokens?: number;
  /** Finite host `usage.cost`, or a list-price estimate when `costEstimated`. */
  costUsd?: number;
  /** `costUsd` was priced from models.dev, not reported by the provider. */
  costEstimated?: boolean;
}

export interface UsageLedgerEvent extends ProviderUsageReport {
  kind: "usage";
  sessionId: string;
  submitId: string;
  /** Sub-agent turns only: the agent that made the request. */
  agentId?: string;
  /** Turn number within the submit, counted per agent (the parent has none). */
  turn: number;
  at: number;
}

export interface UsageScopeTotals {
  promptTokens?: number;
  completionTokens?: number;
  cachedTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
  /** Present only when every event in the scope has a finite costUsd. */
  costUsd?: number;
  /** Some of `costUsd` is a list-price estimate. */
  costEstimated?: boolean;
}

export interface UsageLedgerView {
  thisSubmit: UsageScopeTotals;
  session: UsageScopeTotals & {
    incomplete: boolean;
    /** Set when a session total is omitted because some turns lack usage. */
    incompleteReason?: string;
    eventCount: number;
  };
}

const INCOMPLETE_REASON = "Incomplete — some turns have no provider usage";

export function parseFiniteCost(raw: unknown): number | undefined {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return undefined;
  return raw;
}

export function parseReportedTokenCount(raw: unknown): number | undefined {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return undefined;
  return Math.floor(raw);
}

/** Extract only fields the host actually sent. Does not invent zeros. */
export function parseProviderUsageReport(raw: unknown): ProviderUsageReport {
  if (!raw || typeof raw !== "object") return {};
  const usage = raw as Record<string, unknown>;
  const promptTokens = parseReportedTokenCount(usage.prompt_tokens ?? usage.promptTokens);
  const completionTokens = parseReportedTokenCount(
    usage.completion_tokens ?? usage.completionTokens
  );
  const cachedTokens = parseReportedTokenCount(usage.cachedTokens ?? usage.cached_tokens);
  const cacheWriteTokens = parseReportedTokenCount(usage.cacheWriteTokens);
  const reasoningTokens = parseReportedTokenCount(usage.reasoningTokens);
  const costUsd = parseFiniteCost(usage.cost ?? usage.costUsd);
  return {
    ...(promptTokens !== undefined ? { promptTokens } : {}),
    ...(completionTokens !== undefined ? { completionTokens } : {}),
    ...(cachedTokens !== undefined ? { cachedTokens } : {}),
    ...(cacheWriteTokens !== undefined ? { cacheWriteTokens } : {}),
    ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
    ...(costUsd !== undefined ? { costUsd } : {}),
    ...(costUsd !== undefined && usage.costEstimated === true ? { costEstimated: true } : {})
  };
}

export function mergeProviderUsageReports(
  previous: ProviderUsageReport | undefined,
  next: ProviderUsageReport
): ProviderUsageReport {
  return {
    ...(previous ?? {}),
    ...next
  };
}

function eventHasTokenUsage(event: ProviderUsageReport): boolean {
  return event.promptTokens !== undefined || event.completionTokens !== undefined;
}

function eventHasCost(event: ProviderUsageReport): boolean {
  return event.costUsd !== undefined;
}

function sumScope(events: UsageLedgerEvent[]): UsageScopeTotals {
  const tokensComplete = events.length > 0 && events.every(eventHasTokenUsage);
  const costComplete = events.length > 0 && events.every(eventHasCost);
  const totals: UsageScopeTotals = {};
  if (tokensComplete) {
    totals.promptTokens = events.reduce((sum, event) => sum + (event.promptTokens ?? 0), 0);
    totals.completionTokens = events.reduce((sum, event) => sum + (event.completionTokens ?? 0), 0);
    for (const key of ["cachedTokens", "cacheWriteTokens", "reasoningTokens"] as const) {
      if (events.some((event) => event[key] !== undefined)) {
        totals[key] = events.reduce((sum, event) => sum + (event[key] ?? 0), 0);
      }
    }
  }
  if (costComplete) {
    totals.costUsd = events.reduce((sum, event) => sum + (event.costUsd ?? 0), 0);
    if (events.some((event) => event.costEstimated === true)) totals.costEstimated = true;
  }
  return totals;
}

export function summarizeUsageLedger(
  events: UsageLedgerEvent[],
  submitId?: string
): UsageLedgerView {
  const thisSubmitEvents = submitId ? events.filter((event) => event.submitId === submitId) : [];
  const sessionIncomplete = events.length > 0 && !events.every(eventHasTokenUsage);
  return {
    thisSubmit: sumScope(thisSubmitEvents),
    session: {
      ...sumScope(events),
      incomplete: sessionIncomplete,
      ...(sessionIncomplete ? { incompleteReason: INCOMPLETE_REASON } : {}),
      eventCount: events.length
    }
  };
}

function loadEvents(filePath: string): UsageLedgerEvent[] {
  try {
    const raw = readFileSync(filePath, "utf8");
    const events: UsageLedgerEvent[] = [];
    let unreadable = 0;
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed) as UsageLedgerEvent & { kind?: string };
        if (!parsed || typeof parsed !== "object" || parsed.kind !== "usage") continue;
        if (typeof parsed.sessionId !== "string" || typeof parsed.submitId !== "string") continue;
        events.push({
          kind: "usage",
          sessionId: parsed.sessionId,
          submitId: parsed.submitId,
          ...(typeof parsed.agentId === "string" && parsed.agentId
            ? { agentId: parsed.agentId }
            : {}),
          turn: typeof parsed.turn === "number" ? parsed.turn : events.length + 1,
          at: typeof parsed.at === "number" ? parsed.at : 0,
          ...parseProviderUsageReport(parsed)
        });
      } catch {
        unreadable += 1;
      }
    }
    if (unreadable > 0) {
      console.warn(`[usage-ledger] skipped ${unreadable} unreadable line(s) in ${filePath}`);
    }
    return events;
  } catch (error) {
    noteSuppressedError("usage-ledger.loadEvents", error, "probe");
    return [];
  }
}

export class UsageLedger {
  private sessionId = "";
  private events: UsageLedgerEvent[] = [];
  private readonly persistDir: string | null;

  constructor(options: { persistDir?: string | null } = {}) {
    this.persistDir = options.persistDir === undefined ? getSessionsDir() : options.persistDir;
  }

  bindSession(sessionId: string): UsageLedgerView {
    if (sessionId === this.sessionId) return summarizeUsageLedger(this.events);
    this.sessionId = sessionId;
    this.events =
      this.persistDir && isValidSessionId(sessionId)
        ? loadEvents(resolveSessionEventsPath(this.persistDir, sessionId))
        : [];
    return summarizeUsageLedger(this.events);
  }

  recordTurn(input: {
    sessionId: string;
    submitId: string;
    agentId?: string;
    usage?: ProviderUsageReport;
  }): UsageLedgerView {
    this.bindSession(input.sessionId);
    const usage = parseProviderUsageReport(input.usage ?? {});
    const submitTurns = this.events.filter(
      (event) => event.submitId === input.submitId && event.agentId === input.agentId
    ).length;
    const event: UsageLedgerEvent = {
      kind: "usage",
      sessionId: input.sessionId,
      submitId: input.submitId,
      ...(input.agentId ? { agentId: input.agentId } : {}),
      turn: submitTurns + 1,
      at: Date.now(),
      ...usage
    };
    this.events.push(event);
    this.persist(event);
    return summarizeUsageLedger(this.events, input.submitId);
  }

  summarize(submitId?: string): UsageLedgerView {
    return summarizeUsageLedger(this.events, submitId);
  }

  private persist(event: UsageLedgerEvent): void {
    if (!this.persistDir || !isValidSessionId(event.sessionId)) return;
    mkdirSync(this.persistDir, { recursive: true });
    appendFileSync(
      resolveSessionEventsPath(this.persistDir, event.sessionId),
      `${JSON.stringify(event)}\n`
    );
  }
}
