/**
 * Catalog of recovery `evidenceScope` strings.
 *
 * Builder defaults must come from here so scopes stay a finite, reviewable set
 * Dynamic scopes (file lists, tool+path) use
 * `dynamicEvidenceScope` and are marked as such — not free-form prose sprinkled
 * across call sites.
 */

export const RECOVERY_EVIDENCE_SCOPE = {
  exploreOnlyTurns: "consecutive explore-only turns",
  shallowLocateTurns: "consecutive shallow text/filename locate turns",
  floorBrowseTurns: "consecutive floor browse turns",
  hostCodeLocalization: "host code localization",
  hostRepoContextMap: "host repo context map",
  rejectedStructuralPattern: "rejected structural pattern",
  alreadyEditedReread: "already-edited files being re-read",
  failedPrecisionEdit: "failed precision edit",
  matchMissStreak: "match_miss / identical-intent replace streak",
  readThrashInContext: "repeatedly read file already in context",
  guardedWriteRecovery: "guarded write recovery path",
  narratedPlanWithoutTool: "narrated plan without required tool call",
  answerClaimsWithoutEvidence: "answer figures no tool result of this request contains",
  thinkingWithoutAnswer: "prior turn with thinking but no visible answer",
  currentTargetSlice: "current target slice",
  repeatedToolFailures: "repeated tool/argument failures",
  writesSinceVerify: "writes since the last passing verification",
  currentWorkspaceState: "current workspace state",
  workspaceAfterDiscard: "current workspace state after the discarded turn",
  repeatedToolCycle: "repeated tool cycle",
  malformedStream: "malformed or empty stream output",
  repeatedOutput: "the passage the stream guard cut as repeated",
  streamCutWrite: "write tool arguments cut mid-stream",
  cutToolCall: "tool call arguments cut at the output limit",
  cutAnswer: "answer text cut at the output limit",
  openImplementationTodos: "remaining open implementation todos",
  requestedDeliverables: "requested deliverable outputs",
  failingVerificationChecks: "failing verification checks",
  noMutateWithoutAnswer: "consecutive observe/verify turns without an answer",
  filesModifiedAndVerified: "filesModifiedThisSession + harnessVerifiedProgress",
  filesModifiedThisSession: "filesModifiedThisSession",
  noMutateWithoutWrite: "consecutive observe/verify turns without a workspace write",
  unresolvedDoneGate: "unresolved strict done-gate blockers",
  outstandingVerification: "outstanding verification requirements",
  skillBuildVerification: "skill build verification",
  failingFinalChecks: "failing final checks",
  unbootstrappedGreenfield: "unbootstrapped greenfield workspace",
  backgroundWaitThrash: "repeated sleep/wait refusals while a background shell task is running",
  pendingBackgroundWork: "auto-backgrounded shell work still running at the final answer",
  verifyFixationThrash: "browser verify fixation / loop-cap thrash"
} as const;

const CATALOG_VALUES = new Set<string>(Object.values(RECOVERY_EVIDENCE_SCOPE));

/** True when the scope is a catalog constant (not a dynamic file/tool list). */
export function isCatalogEvidenceScope(scope: string | undefined): boolean {
  return typeof scope === "string" && CATALOG_VALUES.has(scope);
}

/**
 * Incident-specific grounding (paths, failing check names, tool+focus).
 * Prefer catalog scopes for builder defaults; use this only when the set of
 * values is unbounded per run.
 */
export function dynamicEvidenceScope(parts: readonly string[]): string {
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .join(", ");
}
