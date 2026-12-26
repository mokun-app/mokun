/**
 * Agent orchestrator with parent/child hierarchy.
 *
 * Host/façade: lifecycle (submit / execute / cancel / reset), the parent/child
 * tree, and one-line delegation into `orchestrator/` owners. Instance state and
 * its pre-bootstrap defaults live in `orchestrator/orchestrator-state.ts`.
 */

import type { TurnEnding } from "../contracts/agent-state.js";
import type { ProviderMessage, ProviderToolCall } from "../provider/openai-compatible-gateway.js";
import type { ModelRole } from "../models/types.js";
import type { AnyAgentEvent, EventSubscription } from "./events.js";
import type { ImageAttachment } from "../image/types.js";
import type { AttachmentEvidenceTarget } from "./attachment-evidence-policy.js";
import type { OrchestratorStatus, AgentOrchestratorConfig } from "./orchestrator/types.js";
import type { ToolOutcomePresentation } from "./airlock/types.js";
import type { TurnPhase } from "./orchestrator/turn-state-machine.js";
import type {
  RecoveryCeiling,
  RecoveryEvent,
  RecoveryScope
} from "./orchestrator/recovery/recovery-engine.js";
import type { WarmTurnSurface } from "./side-call/warm-side-call.js";
import type { RunControlEntry } from "./orchestrator/phases/run-control-types.js";
import { AgentOrchestratorState } from "./orchestrator/orchestrator-state.js";
import { invokeOrchestratorLoopRecovery } from "./orchestrator/loop-recovery.js";
import { runOrchestratorLoop } from "./orchestrator/phases/run-loop.js";
import { whenStopHooksSettled } from "./orchestrator/phases/finalize-turn-stop-hook.js";
import { bootstrapOrchestrator } from "./orchestrator/instance-bootstrap.js";
import { wirePermissionMiddleware } from "./orchestrator/instance-bootstrap-permission.js";
import {
  maybeRedirectWebCollectionDetour as redirectWebCollectionDetour,
  type WebCollectionDetourRedirectInput
} from "./orchestrator/web-collection-redirect.js";
import {
  setRunControl as setRunControlImpl,
  nextRunControlKey as nextRunControlKeyImpl,
  type RunControlOptions,
  withRunControls as withRunControlsImpl
} from "./orchestrator/run-controls.js";
import {
  discardVisibleAssistantTurn as discardVisibleAssistantTurnImpl,
  emitTurnEndedToClient as emitTurnEndedToClientImpl
} from "./orchestrator/chat-draft-presentation.js";
import {
  replaceTools as replaceToolsImpl,
  setRefreshToolsForContext as setRefreshToolsForContextImpl,
  maybeRefreshToolsForContext as maybeRefreshToolsForContextImpl,
  narratedUnregisteredTools as narratedUnregisteredToolsImpl
} from "./orchestrator/tool-surface.js";
import {
  recordRecovery as recordRecoveryImpl,
  recoveryCount as recoveryCountImpl,
  recordOutcomeAwareQaNudge as recordOutcomeAwareQaNudgeImpl,
  resetSubmitRecoveryBudget as resetSubmitRecoveryBudgetImpl,
  recordDeliverableFidelity as recordDeliverableFidelityImpl,
  authorizeRollbackRecovery as authorizeRollbackRecoveryImpl
} from "./orchestrator/recovery/recovery-facade.js";
import { resolveEditRecoveryLimits } from "./orchestrator/edit-recovery-policy.js";
import { runPostCompactionStep } from "./orchestrator/compaction-facts.js";
import { verifyBaselineRunner } from "./orchestrator/phases/done-check-baseline.js";
import {
  assertReadyForRunImpl,
  beginSpineSubmitImpl,
  beginUserMessageRunImpl,
  buildOrchestratorTodoTailReminder,
  cancelOrchestratorRun,
  getEvidenceLedgerImpl,
  getFilesModifiedThisSessionImpl,
  getQualitySessionDeltaImpl,
  getQaGateStateImpl,
  getSlicePlanActiveImpl,
  getTurnPhaseImpl,
  getForkSurfaceImpl,
  getWarmTurnSurfaceImpl,
  noteSessionFileWriteBaselineImpl,
  recordLiveTurnSurfaceImpl,
  recordProvenanceNearMissImpl,
  resumeFromPermissionImpl,
  suspendForPermissionImpl,
  transitionTurnImpl
} from "./orchestrator/orchestrator-delegates.js";
import { runUserInitiatedCompaction } from "./orchestrator/user-compaction.js";

export type { OrchestratorStatus, AgentOrchestratorConfig };
export type { RunControlEntry };
export { resolveEffectivePromptBudget } from "./orchestrator/provider-payload-policy.js";
export { DEFAULT_TOOL_RISK_MAP } from "./orchestrator/tool-risk-map.js";
export { tryParseStructuredToolEnvelope } from "./orchestrator/structured-tool-mode.js";

type DiscardAudit = Parameters<typeof discardVisibleAssistantTurnImpl>[2];
type OutcomeAwareQaNudgeOptions = Parameters<typeof recordOutcomeAwareQaNudgeImpl>[1];
type ReplaceableTools = Parameters<typeof replaceToolsImpl>[1];

export class AgentOrchestrator extends AgentOrchestratorState {
  private _status: OrchestratorStatus = "idle";
  private liveRun?: Promise<string>;
  private cancelledRun: Promise<string> | undefined;
  private cancelledSignal: AbortSignal | undefined;

  constructor(config: AgentOrchestratorConfig) {
    super(config);

    bootstrapOrchestrator(this, config);
    wirePermissionMiddleware(this, config, {
      onSuspend: (id) => this.suspendForPermission(id),
      onResume: (id) => this.resumeFromPermission(id)
    });
  }

  get status(): OrchestratorStatus {
    return this._status;
  }

  on(handler: (event: AnyAgentEvent) => void): EventSubscription {
    return this.eventEmitter.on(handler);
  }

  discardVisibleAssistantTurn(
    reason?: Parameters<typeof discardVisibleAssistantTurnImpl>[1],
    audit?: DiscardAudit,
    silent = false,
    recommitted = false
  ): void {
    discardVisibleAssistantTurnImpl(this, reason, audit, silent, recommitted);
  }

  emitTurnEndedToClient(
    content: string,
    reasoningContent: string | undefined,
    toolCalls: ProviderToolCall[],
    ending?: TurnEnding
  ): void {
    emitTurnEndedToClientImpl(this, content, reasoningContent, toolCalls, ending);
  }

  async execute(
    message: string,
    attachments?: ImageAttachment[],
    role: ModelRole = "main",
    contextMessages: ProviderMessage[] = []
  ): Promise<string> {
    assertReadyForRunImpl(this._status);
    try {
      beginUserMessageRunImpl(this, message, attachments, contextMessages);
    } catch (error) {
      this.setStatus("idle");
      throw error;
    }
    this.liveRun = this.runLoop(role);
    return await this.liveRun;
  }

  cancel(): void {
    this.cancelledRun = this.liveRun;
    // A Stop with no run in flight keeps the last stopped one.
    this.cancelledSignal = this.run.abortController?.signal ?? this.cancelledSignal;
    cancelOrchestratorRun(this);
  }

  /**
   * Resolves once the last cancelled run has unwound (until then `execute`
   * refuses a new one) and no stop hook it left behind is still running.
   */
  async whenCancelledRunSettled(): Promise<void> {
    await Promise.allSettled([this.cancelledRun]);
    await whenStopHooksSettled(this.cancelledSignal);
  }

  private async runLoop(role: ModelRole): Promise<string> {
    return runOrchestratorLoop(this, role);
  }

  beginSpineSubmit(): void {
    beginSpineSubmitImpl(this);
  }

  recordProvenanceNearMiss(
    toolName: string,
    score: number,
    sourceProvenanceClass: import("./provenance/types.js").ProvenanceClass
  ): void {
    recordProvenanceNearMissImpl(this, toolName, score, sourceProvenanceClass);
  }

  transitionTurn(phase: TurnPhase, reason?: string): void {
    transitionTurnImpl(this, phase, reason);
  }

  private suspendForPermission(toolCallId: string): void {
    suspendForPermissionImpl(this, toolCallId);
  }

  private resumeFromPermission(toolCallId: string): void {
    resumeFromPermissionImpl(this, toolCallId);
  }

  recordRecovery(
    input: Omit<RecoveryEvent, "attempt" | "allowed" | "limit" | "scopeId">,
    limit: number,
    ceiling?: RecoveryCeiling
  ): RecoveryEvent {
    return recordRecoveryImpl(this, input, limit, ceiling);
  }

  recoveryCount(budgetKey: string, scope: RecoveryScope): number {
    return recoveryCountImpl(this, budgetKey, scope);
  }

  recordOutcomeAwareQaNudge(options: OutcomeAwareQaNudgeOptions): RecoveryEvent {
    return recordOutcomeAwareQaNudgeImpl(this, options);
  }

  resetSubmitRecoveryBudget(budgetKey: string): void {
    resetSubmitRecoveryBudgetImpl(this, budgetKey);
  }

  recordDeliverableFidelity(
    toolName: string,
    outcome: ToolOutcomePresentation,
    canonicalArguments?: string,
    resultContent?: string
  ): void {
    recordDeliverableFidelityImpl(this, toolName, outcome, canonicalArguments, resultContent);
  }

  setStatus(status: OrchestratorStatus): void {
    this._status = status;
  }

  setHistory(messages: ProviderMessage[]): void {
    this.history.setHistory(messages);
  }

  getHistory(): ProviderMessage[] {
    return this.history.getHistory();
  }

  /** Append one message at the end of history (never a rewrite: the served prefix stays byte-stable). */
  appendHistoryMessage(message: ProviderMessage): void {
    this.history.addMessage(message);
  }

  /** Chat-stable fork prefix: system + memory + history (no tools/run-controls). */
  getForkPrefix(): Promise<ProviderMessage[]> {
    return Promise.resolve(this.history.getLastBuiltRequestMessages());
  }

  recordLiveTurnSurface(surface: WarmTurnSurface): void {
    recordLiveTurnSurfaceImpl(this, surface);
  }

  getWarmTurnSurface(): WarmTurnSurface | undefined {
    return getWarmTurnSurfaceImpl(this);
  }

  /** The live surface plus the final answer — for idle side calls (title, memory). */
  getForkSurface(): WarmTurnSurface | undefined {
    return getForkSurfaceImpl(this);
  }

  async invokeLoopRecovery(
    stuckOn: string,
    loopDescription: string | undefined,
    activeRole: ModelRole
  ): Promise<string> {
    return invokeOrchestratorLoopRecovery(this, stuckOn, loopDescription, activeRole);
  }

  updateSystemPrompt(prompt: string): boolean {
    if (prompt === this.systemPrompt) return false;
    this.systemPrompt = prompt;
    this.toolSurface.bumpConstitutionGeneration();
    return true;
  }

  setToolContextReminder(reminder: string | undefined): void {
    this.toolContextReminder = reminder;
  }

  maybeRedirectWebCollectionDetour(input: WebCollectionDetourRedirectInput): RecoveryEvent | null {
    return redirectWebCollectionDetour(this, input);
  }

  narratedUnregisteredTools(text: string): string[] {
    return narratedUnregisteredToolsImpl(this, text);
  }

  setRefreshToolsForContext(
    callback: (input: { query: string; reason: string }) => Promise<boolean>
  ): void {
    setRefreshToolsForContextImpl(this, callback);
  }

  async maybeRefreshToolsForContext(
    reason: string,
    extraContext = ""
  ): Promise<RecoveryEvent | null> {
    return maybeRefreshToolsForContextImpl(this, reason, extraContext);
  }

  buildTodoTailReminder(options: { suppress?: boolean } = {}): string | undefined {
    return buildOrchestratorTodoTailReminder(
      this.getTodos,
      this.getActiveTodoObligationEpochId,
      this.registry,
      options
    );
  }

  /** After every structural compaction: re-commit submit context, re-hydrate files. */
  async afterStructuralCompaction(
    bridgeSummary?: string,
    rehydrationMaxTokens?: number
  ): Promise<void> {
    await runPostCompactionStep(
      {
        restateSessionContext: this.restateSessionContext,
        loopCtx: this.run.activeLoopCtx,
        history: this.history,
        workspaceRoot: this.workspaceRoot,
        taskId: this.id
      },
      bridgeSummary,
      rehydrationMaxTokens
    );
  }

  /** User `/compact` — structural bridge that may bypass the automatic epoch gate. */
  async compactHistoryForUser(role: ModelRole = "main") {
    return runUserInitiatedCompaction(this, role);
  }

  replaceTools(tools: ReplaceableTools, subAgentTools: ReplaceableTools): boolean {
    return replaceToolsImpl(this, tools, subAgentTools);
  }

  setAttachmentEvidenceTargets(targets: readonly AttachmentEvidenceTarget[]): void {
    this.submitInput.setAttachmentEvidenceTargets(targets);
  }

  setRunControl(key: string, content: string, options?: RunControlOptions): void {
    setRunControlImpl(this, key, content, options);
  }

  nextRunControlKey(prefix: string): string {
    return nextRunControlKeyImpl(this, prefix);
  }

  withRunControls(messages: ProviderMessage[]): ProviderMessage[] {
    return withRunControlsImpl(this, messages);
  }

  setResolveAttachments(resolveAttachments: AgentOrchestratorConfig["resolveAttachments"]): void {
    this.resolveAttachments = resolveAttachments;
  }

  getQaGateState(): import("./qa-gate.js").QaGateState | undefined {
    return getQaGateStateImpl(this);
  }

  getEvidenceLedger(): import("./evidence/evidence-ledger.js").EvidenceLedger | undefined {
    return getEvidenceLedgerImpl(this);
  }

  getSlicePlanActive(): boolean {
    return getSlicePlanActiveImpl(this);
  }

  getFilesModifiedThisSession(): string[] {
    return getFilesModifiedThisSessionImpl(this);
  }

  /** What this run's scans are judged against: the files it created / grew and the tree before it. */
  getScanSession(): import("../tools/project-verify-baseline.js").ScanSession {
    const sessionDelta = getQualitySessionDeltaImpl(this);
    const memo = this.run.activeLoopCtx?.baselineMemo;
    return {
      ...(sessionDelta ? { sessionDelta } : {}),
      ...(memo && this.preRunTree ? { verifyBaseline: verifyBaselineRunner(this, memo) } : {})
    };
  }

  noteSessionFileWriteBaseline(relPath: string, preWriteContent: string | null): void {
    noteSessionFileWriteBaselineImpl(this, relPath, preWriteContent);
  }

  getTurnPhase(): TurnPhase {
    return getTurnPhaseImpl(this);
  }

  authorizeRollbackRecovery(input: { subject: string; cause: string; remedy: string }): boolean {
    return authorizeRollbackRecoveryImpl(this, input);
  }

  /** Diagnostic-regression rollback arms per serving class (edit-recovery limits). */
  isDiagnosticRollbackArmed(): boolean {
    return resolveEditRecoveryLimits(this.run.activeLoopCtx?.taskHarness.servingClass)
      .rollbackOnDiagnosticRegression;
  }

  /** Whether `name` is on this request's tool surface (the registry is rebuilt from the wire). */
  offersTool(name: string): boolean {
    return this.registry.has(name);
  }

  clearPendingPermissionCallIds(): void {
    this.pendingPermissionCallIds.clear();
  }
}
