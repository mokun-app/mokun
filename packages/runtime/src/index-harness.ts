// ---------------------------------------------------------------------------
// Harness planes: tool effects, airlock, policy, evidence, workplan, trace, replay
// ---------------------------------------------------------------------------
export {
  TOOL_EFFECTS,
  extractWritePathsFromArgs,
  toolWritesFiles,
  FILE_WRITE_TOOLS,
  type ToolEffectSpec
} from "./tools/tool-effects.js";
export {
  type AirlockMode,
  type FidelityReport,
  type ToolOutcome,
  type ToolOutcomePresentation,
  type AirlockInputReport,
  type AirlockExecutionResult
} from "./agent/airlock/types.js";
export {
  AIRLOCK_CONVERTED_TOOLS,
  resolveToolAirlockMode
} from "./agent/airlock/converted-tools.js";
export {
  TurnStateMachine,
  type TurnPhase,
  type TurnTransition
} from "./agent/orchestrator/turn-state-machine.js";
export {
  RecoveryEngine,
  type RecoveryEvent,
  type RecoveryKind,
  type RecoveryScope
} from "./agent/orchestrator/recovery/recovery-engine.js";
export { HarnessPolicyEngine } from "./agent/policy/policy-engine.js";
export { DEFAULT_GUARD_REGISTRY, getGuardDefinition } from "./agent/policy/guard-registry.js";
export type {
  GuardTier,
  GuardVerdict,
  GuardDefinition,
  GuardDecision,
  GuardIncident,
  GuardRemedy,
  PermissionRequest
} from "./agent/policy/types.js";
export {
  EvidenceLedger,
  hashEvidenceSubjects,
  hashEvidenceValue
} from "./agent/evidence/evidence-ledger.js";
export { RequirementStore } from "./agent/evidence/requirement-store.js";
export {
  activeWorkplanEpoch,
  ensureWorkplanForSubmit,
  formatWorkplanPrompt,
  loadWorkplan,
  removeSessionTaskState,
  saveWorkplan,
  upsertWorkplanEpoch
} from "./agent/workplan/index.js";
export { applyToolCallTransition, projectToolCallTransitions } from "./agent/tool-call-record.js";
export type {
  ToolCallRecord,
  ToolCallStatus,
  ToolCallTransition
} from "./agent/tool-call-record.js";
export {
  applyPolicyDecisionToObservability,
  applyRecoveryToObservability,
  applyToolOutcomeToObservability,
  bumpEvidenceRecord,
  emptyHarnessObservability
} from "./agent/harness-observability.js";
export type {
  HarnessObservabilitySnapshot,
  HarnessObservabilityUpdate
} from "./agent/harness-observability.js";
export type {
  Workplan,
  WorkplanEpoch,
  WorkplanLayoutIntent,
  WorkplanStep
} from "./agent/workplan/index.js";
export { WorkspaceEvidenceStore } from "./agent/evidence/workspace-evidence-store.js";
export {
  recordVerificationEvidence,
  requirementForVerification,
  verificationCheckSpec
} from "./agent/evidence/verification-evidence.js";
export { hasFreshVerificationPass } from "./agent/evidence/verification-freshness.js";
export type {
  CheckSpec,
  EvidenceIdentity,
  EvidenceOutcome,
  EvidenceRecord,
  Requirement
} from "./agent/evidence/types.js";
export {
  REPLAY_TRACE_VERSION,
  INCIDENT_FIXTURE_VERSION,
  type ReplayTraceEventV1,
  type ReplayTraceHeaderV1,
  type ReplayToolCallEventV1,
  type ReplayToolResultEventV1,
  type ReplayPolicyEventV1,
  type ReplayToolMode,
  type IncidentFixtureV1,
  type ReplayCallResult,
  type ReplayReport
} from "./agent/trace/types.js";
export { ReplayRedactor } from "./utils/redaction.js";
export {
  ReplayTraceRecorder,
  hashReplayValue,
  type ReplayTraceSink
} from "./agent/trace/trace-recorder.js";
export { attachOtelTraceSink } from "./replay/otel/otel-attach.js";
export { loadReplayTrace } from "./replay/trace-loader.js";
export {
  aggregateSubmitTelemetry,
  meanTelemetry,
  medianTelemetry,
  type SubmitTelemetrySummary,
  type GuardFireCount,
  type RecoveryEventCount,
  type RecoveryBreakdownCount
} from "./agent/trace/submit-telemetry.js";
export {
  readSubmitTelemetryFromTrace,
  aggregateSubmitTelemetryFromLogLines,
  PARITY_JQ_RECIPES,
  PARITY_SQLITE_TRACE_SCHEMA
} from "./replay/submit-telemetry-queries.js";
export {
  formatDesignMomentReport,
  readDesignMomentEvents,
  summarizeDesignMoments
} from "./replay/design-moment-report.js";
export { classifyReplayTool } from "./agent/trace/tool-mode.js";
export { validateIncidentFixture } from "./replay/fixture-validator.js";
export { runToolArgsReplay } from "./replay/replay-runner.js";
export {
  ScriptedProviderGateway,
  runTranscriptReplay,
  type ScriptedTurn,
  type TranscriptReplayOptions,
  type TranscriptReplayResult
} from "./replay/transcript-replay.js";
