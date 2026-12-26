/**
 * Structured submit counters aggregated from replay trace events.
 *
 * Primary source: `policy_decision`, `recovery`, `context`, `run_control`,
 * `prefix_stability`, and `state_transition` rows already emitted by the harness.
 * A `submit_telemetry` summary row is stamped at run_finish for jq-friendly queries.
 */

import type { SubmitBootstrapTelemetry } from "../bootstrap-timing.js";
import { isEditTelemetryToolName } from "../../tools/workspace-write/edit-guidance.js";
import type { ReplayTraceEventV1 } from "./types.js";

export interface GuardFireCount {
  guardId: string;
  /** policy_decision.decision for guard-layer rows (steer, block, nudge, …). */
  tier: string;
  count: number;
}

export interface RecoveryEventCount {
  kind: string;
  count: number;
}

export interface RecoveryBreakdownCount {
  kind: string;
  subject: string;
  causeCode: string;
  budgetKey: string;
  count: number;
  allowedCount: number;
  deniedCount: number;
}

export interface SubmitTelemetrySummary {
  submitId?: string;
  /** Guard-layer interventions (steer, block, recoverable_block, nudge). */
  guardInterventions: number;
  guardFires: GuardFireCount[];
  /** Recovery events (engine attempts) that were allowed — not armed modes. */
  recoveryEventsAllowed: number;
  /** All recovery events grouped by kind (allowed and denied). */
  recoveryEventsByKind: RecoveryEventCount[];
  /** Full recovery provenance; optional for compatibility with older stored summaries. */
  recoveryBreakdown?: RecoveryBreakdownCount[];
  /**
   * Tokens of incident steering + reminders (recovery, todos, budget, turn
   * class) the run-control delivery WROTE into history this submit — each write
   * once, never the system prompt and never a message re-read from history.
   */
  steeringTokensWritten: number;
  /**
   * Tokens of derived context blocks (map, contracts, ledger, session, TOOL
   * CONTEXT, attachment identity) the delivery wrote. Measured separately so
   * the steering diet is not scored against constant context.
   */
  contextTokensWritten: number;
  /** UTF-8 bytes of all blocks the delivery wrote this submit. */
  tailBytesWritten?: number;
  /** UTF-8 bytes of the attachment identity blocks among them. */
  attachmentIdentityBytesWritten?: number;
  runControlsRendered?: number;
  runControlsDeferred?: number;
  runControlsRetired?: number;
  runControlsSuperseded?: number;
  toolSurfaceGrowEvents: number;
  permissionPrompts: number;
  turnsToDone: number;
  verifyRounds: number;
  /** Precision + whole-file write tool invocations this submit. */
  editToolCalls: number;
  /** `edit_recovery_*` guard interventions this submit. */
  editRecoveryInterventions: number;
  /** Batches in which no tool call executed this submit (a counter, not a recovery event). */
  failingBatches?: number;
  outcome?: string;
  /** Latest bootstrap_timing row for this submit. */
  bootstrap?: SubmitBootstrapTelemetry;
}

const GUARD_INTERVENTION_DECISIONS = new Set(["steer", "block", "recoverable_block", "nudge"]);

const PERMISSION_PROMPT_DECISIONS = new Set(["ask", "await_authorization"]);

function countByKey<T>(
  items: readonly T[],
  keyFn: (item: T) => string
): Array<{ key: string; count: number }> {
  const map = new Map<string, number>();
  for (const item of items) {
    const key = keyFn(item);
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

type ControlTally = Required<
  Pick<
    SubmitTelemetrySummary,
    | "steeringTokensWritten"
    | "contextTokensWritten"
    | "tailBytesWritten"
    | "attachmentIdentityBytesWritten"
    | "runControlsRendered"
    | "runControlsDeferred"
    | "runControlsRetired"
    | "runControlsSuperseded"
  >
>;

function emptyControlTally(): ControlTally {
  return {
    steeringTokensWritten: 0,
    contextTokensWritten: 0,
    tailBytesWritten: 0,
    attachmentIdentityBytesWritten: 0,
    runControlsRendered: 0,
    runControlsDeferred: 0,
    runControlsRetired: 0,
    runControlsSuperseded: 0
  };
}

/** Lifecycle counts; the `write` row is the delivery owner's record of what entered history. */
function tallyRunControl(
  tally: ControlTally,
  event: Extract<ReplayTraceEventV1, { type: "run_control" }>
): void {
  const { action } = event;
  if (action === "render") tally.runControlsRendered += 1;
  if (action === "defer_bytes" || action === "defer_arbitration") tally.runControlsDeferred += 1;
  if (action.startsWith("expire_") || action === "retire") tally.runControlsRetired += 1;
  if (action === "supersede" || action === "dedupe") tally.runControlsSuperseded += 1;
  if (action !== "write") return;
  tally.tailBytesWritten += event.bytes ?? 0;
  if (event.tailClass === "steering") tally.steeringTokensWritten += event.tokens ?? 0;
  else tally.contextTokensWritten += event.tokens ?? 0;
  if (event.tailClass === "attachment") tally.attachmentIdentityBytesWritten += event.bytes ?? 0;
}

interface GuardTally {
  rows: Array<{ guardId: string; tier: string }>;
  /** Identity of the guard row just before the current event; any other event clears it. */
  adjacentKey?: string | undefined;
}

/**
 * One intervention per guard per call: a blocking verdict records a decision
 * row and, immediately after it, a block row for the same guard and call.
 * Only that adjacent repeat is folded — providers reuse call ids across turns
 * (`lmstudio_tool_0`), so a submit-wide key would swallow the later calls.
 * Returns whether this event opened a new intervention.
 */
function tallyGuardRow(tally: GuardTally, event: ReplayTraceEventV1): boolean {
  const previous = tally.adjacentKey;
  tally.adjacentKey = undefined;
  if (
    event.type !== "policy_decision" ||
    event.layer !== "guard" ||
    !GUARD_INTERVENTION_DECISIONS.has(event.decision)
  ) {
    return false;
  }
  const guardId = event.guardId ?? event.toolName;
  const key = `${event.agentId ?? ""}\0${event.callId}\0${guardId}`;
  tally.adjacentKey = key;
  if (key === previous) return false;
  tally.rows.push({ guardId, tier: event.decision });
  return true;
}

interface RecoveryRow {
  kind: string;
  subject: string;
  causeCode: string;
  budgetKey: string;
  allowed: boolean;
}

/** The counters one pass over the events fills. */
interface SubmitTally {
  submitId?: string | undefined;
  outcome: string | undefined;
  controls: ControlTally;
  toolSurfaceGrowEvents: number;
  permissionPrompts: number;
  verifyRounds: number;
  turnsToDone: number;
  editToolCalls: number;
  editRecoveryInterventions: number;
  previousToolSchemaHash?: string | undefined;
  bootstrap?: SubmitBootstrapTelemetry | undefined;
  recoveryRows: RecoveryRow[];
}

function emptySubmitTally(runOutcome: string | undefined): SubmitTally {
  return {
    outcome: runOutcome,
    controls: emptyControlTally(),
    toolSurfaceGrowEvents: 0,
    permissionPrompts: 0,
    verifyRounds: 0,
    turnsToDone: 0,
    editToolCalls: 0,
    editRecoveryInterventions: 0,
    recoveryRows: []
  };
}

function tallyEvent(tally: SubmitTally, event: ReplayTraceEventV1, guardCounted: boolean): void {
  switch (event.type) {
    case "run_finish":
      tally.submitId = event.submitId ?? tally.submitId;
      tally.outcome = event.outcome;
      break;
    case "bootstrap_timing":
      tally.submitId = event.submitId ?? tally.submitId;
      tally.bootstrap = event.timing;
      break;
    case "context": {
      tally.submitId = event.submitId ?? tally.submitId;
      const hash = event.toolSchemaHash;
      if (hash) {
        if (tally.previousToolSchemaHash !== undefined && hash !== tally.previousToolSchemaHash) {
          tally.toolSurfaceGrowEvents += 1;
        }
        tally.previousToolSchemaHash = hash;
      }
      break;
    }
    case "run_control":
      tally.submitId = event.submitId ?? tally.submitId;
      tallyRunControl(tally.controls, event);
      break;
    case "policy_decision": {
      tally.submitId = event.submitId ?? tally.submitId;
      if (guardCounted && event.guardId?.startsWith("edit_recovery")) {
        tally.editRecoveryInterventions += 1;
      }
      if (event.layer === "permission" && PERMISSION_PROMPT_DECISIONS.has(event.decision)) {
        tally.permissionPrompts += 1;
      }
      break;
    }
    case "tool_call": {
      tally.submitId = event.submitId ?? tally.submitId;
      if (isEditTelemetryToolName(event.toolName)) {
        tally.editToolCalls += 1;
      }
      break;
    }
    case "recovery": {
      tally.submitId = event.submitId ?? tally.submitId;
      tally.recoveryRows.push({
        kind: event.event.kind,
        subject: event.event.subject,
        causeCode: event.event.causeCode,
        budgetKey: event.event.budgetKey,
        allowed: event.event.allowed
      });
      if (event.event.kind === "verify_nudge" && event.event.allowed) {
        tally.verifyRounds += 1;
      }
      break;
    }
    case "prefix_stability":
      tally.submitId = event.submitId ?? tally.submitId;
      tally.turnsToDone = Math.max(tally.turnsToDone, event.turn);
      break;
    case "state_transition":
      tally.submitId = event.submitId ?? tally.submitId;
      if (event.reason?.startsWith("verification_evidence:gates_ran")) {
        tally.verifyRounds += 1;
      }
      break;
  }
}

function recoveryBreakdownOf(rows: readonly RecoveryRow[]): RecoveryBreakdownCount[] {
  const recoveryBreakdownByKey = new Map<string, RecoveryBreakdownCount>();
  for (const row of rows) {
    const key = JSON.stringify([row.kind, row.subject, row.causeCode, row.budgetKey]);
    const grouped = recoveryBreakdownByKey.get(key) ?? {
      kind: row.kind,
      subject: row.subject,
      causeCode: row.causeCode,
      budgetKey: row.budgetKey,
      count: 0,
      allowedCount: 0,
      deniedCount: 0
    };
    grouped.count += 1;
    if (row.allowed) grouped.allowedCount += 1;
    else grouped.deniedCount += 1;
    recoveryBreakdownByKey.set(key, grouped);
  }
  const recoveryBreakdown = [...recoveryBreakdownByKey.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, grouped]) => grouped);
  return recoveryBreakdown;
}

/**
 * Aggregate one submit's counters from its replay trace events (excluding
 * `submit_telemetry` rows if present). The live recorder aggregates before it
 * records `run_finish`, so it passes `runOutcome`; a `run_finish` in `events`
 * overrides it.
 */
export function aggregateSubmitTelemetry(
  events: readonly ReplayTraceEventV1[],
  runOutcome?: string
): SubmitTelemetrySummary {
  const tally = emptySubmitTally(runOutcome);
  const guardTally: GuardTally = { rows: [] };

  for (const event of events) {
    if (event.type === "submit_telemetry") continue;
    const guardCounted = tallyGuardRow(guardTally, event);
    tallyEvent(tally, event, guardCounted);
  }

  const guardGrouped = countByKey(guardTally.rows, (row) => `${row.guardId}\0${row.tier}`);
  const recoveryGrouped = countByKey(
    tally.recoveryRows.filter((row) => row.allowed),
    (row) => row.kind
  );
  const recoveryBreakdown = recoveryBreakdownOf(tally.recoveryRows);

  return {
    ...(tally.submitId ? { submitId: tally.submitId } : {}),
    guardInterventions: guardTally.rows.length,
    guardFires: guardGrouped.map(({ key, count }) => {
      const [guardId, tier] = key.split("\0");
      return { guardId: guardId ?? "unknown", tier: tier ?? "unknown", count };
    }),
    recoveryEventsAllowed: tally.recoveryRows.filter((row) => row.allowed).length,
    recoveryEventsByKind: recoveryGrouped.map(({ key, count }) => ({ kind: key, count })),
    recoveryBreakdown,
    ...tally.controls,
    toolSurfaceGrowEvents: tally.toolSurfaceGrowEvents,
    permissionPrompts: tally.permissionPrompts,
    turnsToDone: tally.turnsToDone,
    verifyRounds: tally.verifyRounds,
    editToolCalls: tally.editToolCalls,
    editRecoveryInterventions: tally.editRecoveryInterventions,
    ...(tally.outcome ? { outcome: tally.outcome } : {}),
    ...(tally.bootstrap ? { bootstrap: tally.bootstrap } : {})
  };
}

/** Median of numeric samples; 0 when empty. */
export function medianTelemetry(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Mean rounded to one decimal. */
export function meanTelemetry(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sum = values.reduce((total, value) => total + value, 0);
  return Math.round((sum / values.length) * 10) / 10;
}
