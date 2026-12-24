import type { SubAgentTraceRow } from "../agent/sub-agent/types.js";

export const REPLAY_TRACE_VERSION = 1 as const;
export const INCIDENT_FIXTURE_VERSION = 1 as const;

export type ReplayToolMode = "pure" | "fixture_local" | "captured" | "forbidden_live";

export interface ReplayTraceHeaderV1 {
  type: "trace_header";
  version: typeof REPLAY_TRACE_VERSION;
  traceId: string;
  createdAt: string;
  sessionId?: string;
  harnessBuild?: string;
  workspace?: { epoch?: string; contentHash?: string };
}

export interface ReplayContextEventV1 {
  type: "context";
  sequence: number;
  recordedAt: string;
  submitId: string;
  model?: string;
  modelProfile?: Record<string, unknown>;
  sampling?: Record<string, unknown>;
  /** Wire bytes of the request by component (system, history, tool schemas, …). */
  requestBytes?: Record<string, number>;
  promptLayerHashes?: Record<string, string>;
  toolSchemaHash?: string;
  attachmentRefs?: Array<{ id?: string; name?: string; mediaType?: string; size?: number }>;
}

/**
 * How much of the serialized prefix survived from the previous turn.
 *
 * A full re-prefill is the dominant local cost (four of them ate 31.5 of 64.9
 * model minutes in one run), so the trace names the component that moved
 * instead of leaving the cause to be reconstructed by hand.
 *
 * `turnClass` is the attribution: `CONFIG-SWITCH` = the tool block or template
 * kwargs moved, `HISTORY-REWRITE` = the already-served message head moved,
 * `KALT` = nothing survived. Append-only tool-result growth is `normal`.
 */
export interface ReplayPrefixStabilityEventV1 {
  type: "prefix_stability";
  sequence: number;
  recordedAt: string;
  submitId: string;
  turn: number;
  reusePercent: number;
  commonPrefixBytes: number;
  turnClass: import("../agent/orchestrator/prefix-reuse.js").PrefixTurnClass;
}

/**
 * Assertion on the airlock outcome a converted tool call must produce when its
 * recorded arguments and output are replayed through the current fidelity
 * pipeline. This is what turns the incident corpus from a structural check into
 * a real regression net: e.g. the hollow-docx call must resolve to `ok_partial`
 * with the dropped tables reported, never `ok`.
 */
export interface ReplayExpectedOutcomeV1 {
  status: import("../agent/airlock/types.js").ToolOutcome["status"];
  /** Substrings that must each appear in some fidelity `dropped[].what`. */
  droppedIncludes?: string[];
  /** Semantic-normalization rule names that must have fired. */
  normalizationsInclude?: string[];
}

export interface ReplayToolCallEventV1 {
  type: "tool_call";
  sequence: number;
  recordedAt: string;
  submitId?: string;
  callId: string;
  toolName: string;
  /** The call as executed — after the inbound vocabulary rewrite. */
  rawArguments: string;
  normalizedArguments?: string;
  /** The model's own tool name, set only when the inbound rewrite renamed the call. */
  rewrittenFrom?: string;
  /** The model's own arguments, set only when they differ from `rawArguments`. */
  modelArguments?: string;
  mode: ReplayToolMode;
  guardVerdict?: string;
  permissionVerdict?: string;
  expectedOutcome?: ReplayExpectedOutcomeV1;
}

export interface ReplayToolResultEventV1 {
  type: "tool_result";
  sequence: number;
  recordedAt: string;
  callId: string;
  toolName: string;
  output: string;
  outputHash: string;
  /**
   * Model-facing rendering when the airlock delivered a ToolOutcome view
   * that differs from the raw output (enforce mode). Absent when the
   * model saw the raw output unchanged.
   */
  modelOutput?: string;
  isError?: boolean;
  toolOutcome?: import("../agent/airlock/types.js").ToolOutcomePresentation;
  airlockInput?: import("../agent/airlock/types.js").AirlockInputReport;
  workspaceDelta?: Array<
    { operation: "write"; path: string; content: string } | { operation: "delete"; path: string }
  >;
}

export interface ReplayProviderEventV1 {
  type: "provider_finish" | "provider_error";
  sequence: number;
  recordedAt: string;
  submitId?: string;
  finishReason?: string;
  error?: string;
  /** Served model id for this request. */
  model?: string;
  /** Wall time of the provider request (send → stream end / error). */
  durationMs?: number;
  /**
   * Send → first chunk with model output: the wait for the host to start
   * answering. Close to `durationMs` when the host answered in one piece.
   */
  firstOutputMs?: number;
  /** Host-reported usage (+ list-price estimate for hosted endpoints). */
  usage?: import("../agent/orchestrator/usage-ledger.js").ProviderUsageReport;
}

export interface ReplayPolicyEventV1 {
  type: "policy_decision";
  sequence: number;
  recordedAt: string;
  submitId?: string;
  callId: string;
  toolName: string;
  /** Set when a sub-agent made the call (its id; the parent's calls omit it). */
  agentId?: string;
  layer: "guard" | "permission" | "snapshot";
  decision:
    | "pass"
    | "warn"
    | "block"
    | "ask"
    | "allow"
    | "deny"
    | "steer"
    | "nudge"
    | "recoverable_block"
    | "await_authorization";
  reason?: string;
  guardId?: string;
  subject?: string;
  incident?: string;
  artifactId?: string;
  overlapRatio?: number;
  /** Peak semantic similarity the provenance decision rested on (absent when no embedding ran). */
  semanticOverlap?: number;
  sourceProvenanceClass?: import("../agent/provenance/types.js").ProvenanceClass;
  servingClass?: import("../agent/task-harness/task-harness-types.js").ServingClass;
  thrashBump?: boolean;
  actClass?: string;
  occupancy?: string;
  effectiveStrictness?: string;
  modelId?: string;
  reliabilityTier?: import("../models/model-runtime-profile.js").ModelReliabilityTier;
}

export interface ReplayRunEventV1 {
  type: "run_finish";
  sequence: number;
  recordedAt: string;
  submitId?: string;
  outcome: "completed" | "cancelled" | "failed" | "blocked";
}

export interface ReplayStateTransitionEventV1 {
  type: "state_transition";
  sequence: number;
  recordedAt: string;
  submitId?: string;
  agentId: string;
  from: import("../agent/orchestrator/turn-state-machine.js").TurnPhase;
  to: import("../agent/orchestrator/turn-state-machine.js").TurnPhase;
  reason?: string;
  artifactId?: string;
  valid: boolean;
}

export interface ReplayRecoveryEventV1 {
  type: "recovery";
  sequence: number;
  recordedAt: string;
  submitId?: string;
  event: import("../agent/orchestrator/recovery/recovery-engine.js").RecoveryEvent;
}

export interface ReplayRunControlEventV1 {
  type: "run_control";
  sequence: number;
  recordedAt: string;
  submitId?: string;
  action:
    | "set"
    | "retire"
    | "expire_ttl"
    | "expire_oneshot"
    | "expire_unserved"
    | "prune_bytes"
    | "defer_bytes"
    | "defer_arbitration"
    | "render"
    | "write"
    | "compact_mandatory"
    | "supersede"
    | "dedupe"
    | "soft_budget_exceeded";
  controlKey: string;
  /** ControlSignalKind when known (e.g. "recovery", "verification_follow_up"). */
  family?: string;
  /** Serialized content bytes. */
  bytes?: number;
  /** `write`: estimated tokens of the message written into history. */
  tokens?: number;
  /** `write`: which accounting bucket the written block belongs to. */
  tailClass?: "steering" | "context" | "attachment";
  /** Mandatory tail bytes immediately before/after the minimal recovery render. */
  mandatoryBytesBeforeCompaction?: number;
  mandatoryBytesAfterCompaction?: number;
  /** Whether this lifecycle event represents model delivery. */
  delivered?: boolean;
  /** Bounded machine-readable lifecycle reason. */
  reason?: string;
  /** `set` / `write`: hash of the control body the model reads. */
  textHash?: string;
  /** `set` / `write`: the body (capped, redacted), present only when it differs from the last traced for this key. */
  text?: string;
}

/** One row per user submit with scoreboard counters (jq-friendly). */
export interface ReplaySubmitTelemetryEventV1 {
  type: "submit_telemetry";
  sequence: number;
  recordedAt: string;
  submitId?: string;
  summary: import("./submit-telemetry.js").SubmitTelemetrySummary;
}

/** Bootstrap phase breakdown stamped once per submit after LoopTurnContext.bootstrap. */
export interface ReplayBootstrapTimingEventV1 {
  type: "bootstrap_timing";
  sequence: number;
  recordedAt: string;
  submitId?: string;
  timing: import("../agent/bootstrap-timing.js").SubmitBootstrapTelemetry;
}

/**
 * A model turn the harness took back or re-committed (`discardVisibleAssistantTurn`).
 * Without this row a discard is only a console line and a GUI event, so trace
 * audits could not count withdrawn answers.
 */
export interface ReplayTurnDiscardedEventV1 {
  type: "turn_discarded";
  sequence: number;
  recordedAt: string;
  submitId?: string;
  /** The gate / recovery code that discarded the turn, when known. */
  code?: string;
  /** Dropped without a trace in the client (never visible, or soft-continue). */
  silent: boolean;
  /** The same answer is re-committed in the same frame (a mechanical re-emit). */
  recommitted: boolean;
  contentChars?: number;
  reasoningChars?: number;
  /** `stream_repetition` only: which detector fired, on which channel, and the repeating text (≤ 400 chars). */
  repetitionDetector?: "rolling_window" | "paragraph" | "sentence";
  repetitionChannel?: "content" | "reasoning";
  repetitionUnit?: string;
  /** The end of the cut channel's text (≤ 800 chars): a spiral or a draft. */
  repetitionContext?: string;
  /** `malformed_tool_json` only: the call no repair could read, name and argument text (≤ 400 chars). */
  malformedCall?: string;
}

/**
 * Assistant answer text the harness removed before delivery (written by the
 * answer-channel backstop, `handleAnswerChannelBackstop`). Size and proof only,
 * never the text: `structural` is a tagged control block or canary, `span` a
 * sentence or line found verbatim in a control body of the request.
 */
export interface ReplayAnswerTextRemovedEventV1 {
  type: "answer_text_removed";
  sequence: number;
  recordedAt: string;
  submitId?: string;
  source: "structural" | "span";
  chars: number;
}

/** One sub-agent run's lifecycle and model turns (the run's own trace rows). */
export interface ReplaySubAgentEventV1 extends SubAgentTraceRow {
  type: "subagent";
  sequence: number;
  recordedAt: string;
  submitId?: string;
}

/**
 * One post-write check the harness ran in-process (today: the chat HTML
 * render check, each auto-verify check). Report-only checks are invisible to the model's tools, so
 * the trace is the only proof they ran.
 */
export interface ReplayVerificationCheckEventV1 {
  type: "verification_check";
  sequence: number;
  recordedAt: string;
  submitId?: string;
  agentId?: string;
  /** Which check, e.g. "chat_html_render". */
  check: string;
  /** What it checked (workspace-relative path). */
  subject: string;
  outcome: "clean" | "findings" | "unavailable";
  findings: number;
  /** Head of a failed check's own summary — the trace is the only place it survives. */
  detail?: string;
}

/**
 * One timed design moment (U1–U5 of the Design-Everywhere plan): how long the
 * user waited between an action and its visible result. The vocabulary and the
 * split by serving class are `design/design-moments.ts`; the report is
 * `replay/design-moment-report.ts`.
 */
export interface ReplayDesignMomentEventV1 {
  type: "design_moment";
  sequence: number;
  recordedAt: string;
  submitId?: string;
  moment: import("../design/design-moments.js").DesignMoment;
  /** Which kind of the moment (e.g. `undo` / `redo`); a bounded token. */
  variant?: string;
  outcome: import("../design/design-moments.js").DesignMomentOutcome;
  durationMs: number;
  servingClass?: import("../agent/task-harness/task-harness-types.js").ServingClass;
}

export type ReplayTraceEventV1 =
  | ReplayTraceHeaderV1
  | ReplayContextEventV1
  | ReplayToolCallEventV1
  | ReplayToolResultEventV1
  | ReplayPolicyEventV1
  | ReplayProviderEventV1
  | ReplayRunEventV1
  | ReplayStateTransitionEventV1
  | ReplayRecoveryEventV1
  | ReplayRunControlEventV1
  | ReplayPrefixStabilityEventV1
  | ReplaySubmitTelemetryEventV1
  | ReplayBootstrapTimingEventV1
  | ReplayTurnDiscardedEventV1
  | ReplayAnswerTextRemovedEventV1
  | ReplaySubAgentEventV1
  | ReplayVerificationCheckEventV1
  | ReplayDesignMomentEventV1;

export interface IncidentFixtureV1 {
  version: typeof INCIDENT_FIXTURE_VERSION;
  id: string;
  incidentClass: string;
  description: string;
  coverage: "live_tool_args" | "captured_only";
  setupFiles: Array<{ path: string; content: string }>;
  events: Array<ReplayToolCallEventV1 | ReplayToolResultEventV1>;
  expected: { outcome: string; assertions?: string[] };
}

export interface ReplayCallResult {
  callId: string;
  toolName: string;
  mode: ReplayToolMode;
  status: "matched" | "mismatched" | "captured" | "invalid";
  expected?: string;
  actual?: string;
  error?: string;
  /** Outcome the recorded call resolves to through the current airlock. */
  airlockOutcome?: import("../agent/airlock/types.js").ToolOutcomePresentation;
  /** Populated when an `expectedOutcome` assertion failed. */
  outcomeMismatch?: string;
}

export interface ReplayReport {
  fixtureId?: string;
  workspaceRoot: string;
  calls: ReplayCallResult[];
  matched: boolean;
}
