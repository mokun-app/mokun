/** Host/façade of one agent: the state the loop reads, and delegation into `orchestrator/` owners. */

import type { TurnEnding } from "../../contracts/agent-state.js";
import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import type { ModelRole } from "../../models/types.js";
import type { ModelRuntimeProfile } from "../../models/model-runtime-profile.js";
import type { AgentEventEmitter, AnyAgentEvent, EventSubscription } from "../events.js";
import type { ImageAttachment } from "../../image/types.js";
import type { AttachmentEvidenceTarget } from "../attachment-evidence-policy.js";
import { StreamAccumulator } from "../dialect/stream-accumulator.js";
import { ToolRegistry } from "../tool-registry.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import type { ModelSelectionResult } from "../sub-agent.js";
import type { ToolOutcomePresentation } from "../airlock/types.js";
import type { HarnessPolicyEngine } from "../policy/policy-engine.js";
import { UntrustedContentLedger } from "../provenance/untrusted-content-ledger.js";
import type { OrchestratorStatus, AgentOrchestratorConfig } from "./types.js";
import { PromptStabilityMonitor } from "./prompt-stability.js";
import type { TurnPhase, TurnStateMachine } from "./turn-state-machine.js";
import type {
  RecoveryCeiling,
  RecoveryEngine,
  RecoveryEvent,
  RecoveryScope
} from "./recovery/recovery-engine.js";
import type { ControlDelivery } from "./run-control-delivery.js";
import { LoopGuard } from "./loop-guards.js";
import type { HistoryManager } from "./history/history-manager.js";
import type { SubAgentHandler } from "./sub-agent-handler.js";
import { SubAgentResultCompactor } from "./sub-agent-results.js";
import { DialectLatchState } from "./host-dialect-state.js";
import { ownerCallbacksOf, type OwnerCallbacks } from "./host-owner-callbacks.js";
import { RunHandleState } from "./host-run-state.js";
import { SubmitCounterState } from "./host-submit-counters-state.js";
import { SubmitInputState } from "./host-submit-input-state.js";
import { ToolSurfaceState } from "./host-tool-surface-state.js";
import type { RunControlEntry } from "./phases/run-control-types.js";
import { RECOVERY_BUDGETS, type RecoveryBudgetKey } from "../turn/run/recovery-budgets.js";
import type { WarmTurnSurface } from "../side-call/warm-side-call.js";
import { RunLifecycle } from "./orchestrator-run-lifecycle.js";
import { beginUserMessageRun } from "./orchestrator-run-entry.js";
import * as facade from "./orchestrator-facade-helpers.js";
import * as spine from "./orchestrator-spine-facade.js";
import { beginSubmit } from "./reset-submit-scoped-state.js";
import { invokeOrchestratorLoopRecovery } from "./loop-recovery.js";
import { runOrchestratorLoop } from "./phases/run-loop.js";
import { bootstrapOrchestrator } from "./instance-bootstrap.js";
import { wirePermissionMiddleware } from "./instance-bootstrap-permission.js";
import * as webCollection from "./web-collection-redirect.js";
import * as runControls from "./run-controls.js";
import * as chatDraft from "./chat-draft-presentation.js";
import * as surfaceRefresh from "./tool-surface.js";
import * as recovery from "./recovery/recovery-facade.js";
import { postCompactionHostOf, runPostCompactionStep } from "./compaction-facts.js";
import { runUserInitiatedCompaction } from "./user-compaction.js";
import type { RunControlKey } from "./run-control-keys.js";

export type { OrchestratorStatus, AgentOrchestratorConfig };
export type { RunControlEntry };
export { resolveEffectivePromptBudget } from "../turn/provider-limits/provider-payload-policy.js";
export { DEFAULT_TOOL_RISK_MAP } from "../turn/tool-call/tool-risk-map.js";
export { tryParseStructuredToolEnvelope } from "../turn/tool-call/structured-tool-mode.js";

type ReplaceableTools = Parameters<typeof surfaceRefresh.replaceTools>[1];

export class AgentOrchestrator {
  // Config-derived fields, the spine engines, `history` and `subAgentHandler`
  // are assigned by `bootstrapOrchestrator` during construction.
  readonly id!: string;
  readonly eventEmitter!: AgentEventEmitter;
  readonly registry: ToolRegistry = new ToolRegistry();

  systemPrompt!: string;
  toolContextReminder: string | undefined;
  readonly acc = new StreamAccumulator();

  maxTurns!: number;
  middlewares!: ToolMiddleware[];
  gateway!: AgentOrchestratorConfig["gateway"];
  gatewayForRole: AgentOrchestratorConfig["gatewayForRole"];
  modelForRole!: (role: ModelRole) => Promise<ModelSelectionResult>;
  enableThinking!: boolean;
  readonly reasoningEffort: AgentOrchestratorConfig["reasoning_effort"];
  readonly submitInput = new SubmitInputState();

  history!: HistoryManager;
  loopGuard = new LoopGuard();
  readonly submitCounters = new SubmitCounterState();
  refreshToolsForContext?: (input: { query: string; reason: string }) => Promise<boolean>;
  get maxLoopRecoveries(): number {
    return RECOVERY_BUDGETS.loopGlobal.limit;
  }
  get maxStreamRepetitionRetries(): number {
    return RECOVERY_BUDGETS.streamRepetition.limit;
  }
  subAgentHandler!: SubAgentHandler;
  readonly subAgentResultCompactor = new SubAgentResultCompactor();
  readonly hookRunner: AgentOrchestratorConfig["hookRunner"];
  readonly owner: OwnerCallbacks;

  readonly toolSurface = new ToolSurfaceState();
  readonly promptStability = new PromptStabilityMonitor();
  readonly run = new RunHandleState();
  /** Exit-0 package-manager install seen this session (scaffold-established). */
  sessionSuccessfulToolchainInstall = false;

  modelProfileCache = new Map<string, ModelRuntimeProfile>();
  readonly _filesCreatedBySubAgents = new Set<string>();
  readonly dialect = new DialectLatchState();
  readonly workspaceRoot!: string;
  readonly sessionId!: string;
  readonly responseMode!: "chat" | "code";
  forkSkillCall: AgentOrchestratorConfig["forkSkillCall"];
  resolveCapabilityCall: AgentOrchestratorConfig["resolveCapabilityCall"];
  readonly getTodos: AgentOrchestratorConfig["getTodos"];
  readonly getActiveTodoObligationEpochId: AgentOrchestratorConfig["getActiveTodoObligationEpochId"];
  readonly getMaxPromptTokens: AgentOrchestratorConfig["getMaxPromptTokens"];
  getServedContextTokens: AgentOrchestratorConfig["getServedContextTokens"];
  readonly prepareServingModel: AgentOrchestratorConfig["prepareServingModel"];
  readonly getWorkingFolder: AgentOrchestratorConfig["getWorkingFolder"];
  readonly restateSessionContext: AgentOrchestratorConfig["restateSessionContext"];
  readonly sessionShellGrants: AgentOrchestratorConfig["sessionShellGrants"];
  readonly getReadRoots: AgentOrchestratorConfig["getReadRoots"];
  resolveAttachments: AgentOrchestratorConfig["resolveAttachments"];
  readonly traceRecorder: AgentOrchestratorConfig["traceRecorder"];
  /** A permission controller is wired, so `ask` verdicts can reach a human. */
  readonly hasPermissionChannel: boolean;
  searchProjectKnowledge: AgentOrchestratorConfig["searchProjectKnowledge"];
  embedTexts: AgentOrchestratorConfig["embedTexts"];
  readonly finalQaGateMode!: NonNullable<AgentOrchestratorConfig["finalQaGateMode"]>;
  readonly preRunTree: AgentOrchestratorConfig["preRunTree"];
  readonly turnState!: TurnStateMachine;
  readonly recoveryEngine!: RecoveryEngine;
  readonly policyEngine!: HarnessPolicyEngine;
  readonly pendingPermissionCallIds = new Set<string>();
  readonly unresolvedPartialDeliverables = new Map<string, ToolOutcomePresentation>();
  readonly untrustedContentLedger: UntrustedContentLedger;
  readonly activeRunControls = new Map<string, RunControlEntry>();
  readonly controlDeliveries = new Map<string, ControlDelivery>();

  private readonly lifecycle = new RunLifecycle({
    beginRun: (message, attachments, contextMessages) =>
      beginUserMessageRun(this, message, attachments, contextMessages),
    runLoop: (role) => this.runLoop(role),
    abortSignal: () => this.run.abortController?.signal,
    abortRun: () => facade.cancelOrchestratorRun(this)
  });

  constructor(config: AgentOrchestratorConfig) {
    this.untrustedContentLedger = config.untrustedContentLedger ?? new UntrustedContentLedger();
    // An `ask` path-boundary verdict is only answerable when a controller exists;
    // otherwise the pre-guard has to keep refusing it itself.
    this.hasPermissionChannel = Boolean(config.permissionPolicy && config.permissionController);
    this.owner = ownerCallbacksOf(config);
    this.resolveAttachments = config.resolveAttachments;

    bootstrapOrchestrator(this, config);
    wirePermissionMiddleware(this, config, spine.permissionSpineHooks(this));
  }

  get status(): OrchestratorStatus {
    return this.lifecycle.status;
  }

  on(handler: (event: AnyAgentEvent) => void): EventSubscription {
    return this.eventEmitter.on(handler);
  }

  discardVisibleAssistantTurn(
    reason?: Parameters<typeof chatDraft.discardVisibleAssistantTurn>[1],
    audit?: Parameters<typeof chatDraft.discardVisibleAssistantTurn>[2],
    silent = false,
    recommitted = false
  ): void {
    chatDraft.discardVisibleAssistantTurn(this, reason, audit, silent, recommitted);
  }

  emitTurnEndedToClient(
    content: string,
    reasoningContent: string | undefined,
    toolCalls: ProviderToolCall[],
    ending?: TurnEnding
  ): void {
    chatDraft.emitTurnEndedToClient(this, content, reasoningContent, toolCalls, ending);
  }

  execute(
    message: string,
    attachments?: ImageAttachment[],
    role: ModelRole = "main",
    contextMessages: ProviderMessage[] = []
  ): Promise<string> {
    return this.lifecycle.execute(message, attachments, role, contextMessages);
  }

  cancel(): void {
    this.lifecycle.cancel();
  }

  /** See `RunLifecycle.whenCancelledRunSettled`. */
  whenCancelledRunSettled(): Promise<void> {
    return this.lifecycle.whenCancelledRunSettled();
  }

  private async runLoop(role: ModelRole): Promise<string> {
    return runOrchestratorLoop(this, role);
  }

  beginSpineSubmit(): void {
    beginSubmit(this);
  }

  transitionTurn(phase: TurnPhase, reason?: string): void {
    spine.transitionTurn(this, phase, reason);
  }

  recordRecovery(
    input: recovery.RecoveryAttempt,
    limit: number,
    ceiling?: RecoveryCeiling
  ): RecoveryEvent {
    return recovery.recordRecovery(this, input, limit, ceiling);
  }

  recoveryCount(budgetKey: RecoveryBudgetKey, scope: RecoveryScope): number {
    return recovery.recoveryCount(this, budgetKey, scope);
  }

  recordOutcomeAwareQaNudge(
    options: Parameters<typeof recovery.recordOutcomeAwareQaNudge>[1]
  ): RecoveryEvent {
    return recovery.recordOutcomeAwareQaNudge(this, options);
  }

  resetSubmitRecoveryBudget(budgetKey: RecoveryBudgetKey): void {
    recovery.resetSubmitRecoveryBudget(this, budgetKey);
  }

  setStatus(status: OrchestratorStatus): void {
    this.lifecycle.setStatus(status);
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

  getWarmTurnSurface(): WarmTurnSurface | undefined {
    return facade.getWarmTurnSurface(this);
  }

  /** The live surface plus the final answer — for idle side calls (title, memory). */
  getForkSurface(): WarmTurnSurface | undefined {
    return facade.getForkSurface(this);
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

  maybeRedirectWebCollectionDetour(
    input: webCollection.WebCollectionDetourRedirectInput
  ): RecoveryEvent | null {
    return webCollection.maybeRedirectWebCollectionDetour(this, input);
  }

  setRefreshToolsForContext(
    callback: (input: { query: string; reason: string }) => Promise<boolean>
  ): void {
    surfaceRefresh.setRefreshToolsForContext(this, callback);
  }

  async maybeRefreshToolsForContext(
    reason: string,
    extraContext = ""
  ): Promise<RecoveryEvent | null> {
    return surfaceRefresh.maybeRefreshToolsForContext(this, reason, extraContext);
  }

  /** After every structural compaction: re-commit submit context, re-hydrate files. */
  async afterStructuralCompaction(
    bridgeSummary?: string,
    rehydrationMaxTokens?: number
  ): Promise<void> {
    const host = postCompactionHostOf(this);
    await runPostCompactionStep(host, bridgeSummary, rehydrationMaxTokens);
  }

  /** User `/compact` — structural bridge that may bypass the automatic epoch gate. */
  async compactHistoryForUser(role: ModelRole = "main") {
    return runUserInitiatedCompaction(this, role);
  }

  replaceTools(tools: ReplaceableTools, subAgentTools: ReplaceableTools): boolean {
    return surfaceRefresh.replaceTools(this, tools, subAgentTools);
  }

  setAttachmentEvidenceTargets(targets: readonly AttachmentEvidenceTarget[]): void {
    this.submitInput.setAttachmentEvidenceTargets(targets);
  }

  setRunControl(
    key: RunControlKey,
    content: string,
    options?: runControls.RunControlOptions
  ): void {
    runControls.setRunControl(this, key, content, options);
  }

  withRunControls(messages: ProviderMessage[]): ProviderMessage[] {
    return runControls.withRunControls(this, messages);
  }

  setResolveAttachments(resolveAttachments: AgentOrchestratorConfig["resolveAttachments"]): void {
    this.resolveAttachments = resolveAttachments;
  }

  getQaGateState(): import("../qa-gate.js").QaGateState | undefined {
    return facade.getQaGateState(this);
  }

  getEvidenceLedger(): import("../evidence/evidence-ledger.js").EvidenceLedger | undefined {
    return facade.getEvidenceLedger(this);
  }

  getSlicePlanActive(): boolean {
    return facade.getSlicePlanActive(this);
  }

  getFilesModifiedThisSession(): string[] {
    return facade.getFilesModifiedThisSession(this);
  }

  getScanSession(): import("../../tools/project-verify-baseline.js").ScanSession {
    return facade.getScanSession(this);
  }

  noteSessionFileWriteBaseline(relPath: string, preWriteContent: string | null): void {
    facade.noteSessionFileWriteBaseline(this, relPath, preWriteContent);
  }

  getTurnPhase(): TurnPhase {
    return facade.getTurnPhase(this);
  }

  authorizeRollbackRecovery(input: { subject: string; cause: string; remedy: string }): boolean {
    return recovery.authorizeRollbackRecovery(this, input);
  }

  isDiagnosticRollbackArmed(): boolean {
    return facade.isDiagnosticRollbackArmed(this);
  }

  /** Whether `name` is on this request's tool surface (the registry is rebuilt from the wire). */
  offersTool(name: string): boolean {
    return this.registry.has(name);
  }

  clearPendingPermissionCallIds(): void {
    this.pendingPermissionCallIds.clear();
  }
}
