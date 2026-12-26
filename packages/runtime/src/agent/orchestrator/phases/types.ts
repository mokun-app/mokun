/**
 * The phase spine's shared vocabulary.
 *
 * `OrchestratorHost` is the surface of `AgentOrchestrator` that phase
 * functions call instead of `this`. `TurnContext` is the per-submit state bag
 * threaded through every phase call. `TurnOutcome` / `StreamTurnOutcome` are
 * the explicit discriminated unions `runLoop` dispatches on.
 */

import type { DiscardReason, TurnDiscardAudit } from "../chat-draft-presentation.js";
import type {
  ProviderMessage,
  ProviderToolCall,
  ProviderToolDefinition
} from "../../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../../models/provider-types.js";
import type { ModelRole, PrepareServingModel } from "../../../models/types.js";
import type { ModelSelectionResult } from "../../sub-agent.js";
import type { ModelRuntimeProfile } from "../../../models/model-runtime-profile.js";
import type { AgentEventEmitter } from "../../events.js";
import type { StreamAccumulator } from "../../dialect/stream-accumulator.js";
import type { ToolRegistry } from "../../tool-registry.js";
import type { ToolMiddleware } from "../../tool-middleware.js";
import type { HistoryManager } from "../history/history-manager.js";
import type { StreamHandler } from "../stream-handler.js";
import type { SubAgentHandler } from "../sub-agent-handler.js";
import type { SubAgentResultCompactor } from "../sub-agent-results.js";
import type { LoopGuard } from "../loop-guards.js";
import type { PromptStabilityMonitor } from "../prompt-stability.js";
import type { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import type { TurnStateMachine, TurnPhase } from "../turn-state-machine.js";
import type { RecoveryEngine, RecoveryEvent, RecoveryScope } from "../recovery/recovery-engine.js";
import type { HarnessPolicyEngine } from "../../policy/policy-engine.js";
import type { ToolOutcomePresentation } from "../../airlock/types.js";
import type { AgentOrchestratorConfig } from "../types.js";
import type { SamplingParams } from "../../../models/sampling-policy.js";
import type { RunControlOptions } from "../run-controls.js";
import type { CompletedTurn, RetryTurn } from "./complete-turn.js";
import type { UntrustedContentLedger } from "../../provenance/untrusted-content-ledger.js";
import type { DialectLatchState } from "../host-dialect-state.js";
import type { RunHandleState } from "../host-run-state.js";
import type { ToolSurfaceState } from "../host-tool-surface-state.js";
import type { SubmitCounterState } from "../host-submit-counters-state.js";
import type { SubmitInputState } from "../host-submit-input-state.js";
import { type RunControlEntry } from "./run-control-types.js";

/** Provider-neutral control stored before an adapter chooses its wire role. */
export type { ProviderControlBlock } from "../../../provider/history-message-sanitizer.js";

/** The long-lived collaborators of one orchestrator. */
export interface OrchestratorServices {
  readonly eventEmitter: AgentEventEmitter;
  readonly registry: ToolRegistry;
  readonly acc: StreamAccumulator;
  readonly gateway: ProviderGateway;
  /** When set, streams use the gateway for the turn's role (cross-provider roles). */
  readonly gatewayForRole: ((role: ModelRole) => ProviderGateway) | undefined;
  readonly history: HistoryManager;
  readonly loopGuard: LoopGuard;
  readonly promptStability: PromptStabilityMonitor;
  readonly turnState: TurnStateMachine;
  readonly recoveryEngine: RecoveryEngine;
  readonly policyEngine: HarnessPolicyEngine;
  readonly subAgentHandler: SubAgentHandler;
  readonly subAgentResultCompactor: SubAgentResultCompactor;
  readonly hookRunner: AgentOrchestratorConfig["hookRunner"];
  readonly modelForRole: (role: ModelRole) => Promise<ModelSelectionResult>;
  readonly middlewares: ToolMiddleware[];
  readonly traceRecorder: AgentOrchestratorConfig["traceRecorder"];
  readonly untrustedContentLedger: UntrustedContentLedger;
}

/** Mutable run and session state read or written across phase calls. */
export interface OrchestratorRunState {
  readonly _filesCreatedBySubAgents: Set<string>;
  readonly unresolvedPartialDeliverables: Map<string, ToolOutcomePresentation>;
  readonly activeRunControls: Map<string, RunControlEntry>;
  /** Last history write per served control (`run-control-delivery.ts`). */
  readonly controlDeliveries: Map<string, import("../run-control-delivery.js").ControlDelivery>;
  readonly modelProfileCache: Map<string, ModelRuntimeProfile>;
  readonly run: RunHandleState;
  sessionSuccessfulToolchainInstall: boolean;
  readonly toolSurface: ToolSurfaceState;
  readonly dialect: DialectLatchState;
  readonly submitCounters: SubmitCounterState;
  readonly submitInput: SubmitInputState;
}

/** What the orchestrator was configured with; fixed for its lifetime. */
export interface OrchestratorSettings {
  readonly id: string;
  readonly workspaceRoot: string;
  /** The conversation served (`AgentOrchestratorConfig.sessionId`). */
  readonly sessionId: string;
  readonly responseMode: "chat" | "code";
  readonly maxTurns: number;
  /** The chat's shell grants: a widened sandbox is not the closed one a provenance hit may rest on. */
  readonly sessionShellGrants: AgentOrchestratorConfig["sessionShellGrants"];
  /** A permission controller is wired, so `ask` verdicts can reach a human. */
  readonly hasPermissionChannel: boolean;
  readonly finalQaGateMode: NonNullable<AgentOrchestratorConfig["finalQaGateMode"]>;
  readonly preRunTree: AgentOrchestratorConfig["preRunTree"];
  readonly enableThinking: boolean;
  readonly reasoningEffort:
    "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | undefined;
  readonly systemPrompt: string;
  readonly toolContextReminder: string | undefined;
  readonly maxLoopRecoveries: number;
  readonly maxStreamRepetitionRetries: number;
}

/** What the orchestrator asks its owner while a run is in flight. */
export interface OrchestratorCallbacks {
  readonly onTaskHarnessContext: AgentOrchestratorConfig["onTaskHarnessContext"];
  readonly forkSkillCall: import("../types.js").AgentOrchestratorConfig["forkSkillCall"];
  readonly resolveCapabilityCall: import("../types.js").AgentOrchestratorConfig["resolveCapabilityCall"];
  readonly getTodos:
    (() => Array<{ status: string; content: string; obligationEpochId?: string }>) | undefined;
  readonly getActiveTodoObligationEpochId: (() => string | null) | undefined;
  readonly getMaxPromptTokens: (() => number | undefined) | undefined;
  readonly getServedContextTokens:
    ((role?: ModelRole, modelId?: string) => number | undefined) | undefined;
  readonly prepareServingModel: PrepareServingModel | undefined;
  readonly getWorkingFolder: (() => string | null) | undefined;
  readonly getReadRoots: (() => string[]) | undefined;
  readonly getSkillWorkspacePolicy: AgentOrchestratorConfig["getSkillWorkspacePolicy"] | undefined;
  readonly getModelReliabilityTierOverride:
    AgentOrchestratorConfig["getModelReliabilityTierOverride"] | undefined;
  readonly getLiveProviderContext: AgentOrchestratorConfig["getLiveProviderContext"] | undefined;
  readonly takeSteerMessages: AgentOrchestratorConfig["takeSteerMessages"] | undefined;
  readonly hasSteerMessages: AgentOrchestratorConfig["hasSteerMessages"] | undefined;
  readonly runStopHook: AgentOrchestratorConfig["runStopHook"] | undefined;
  readonly getApprovalMode: AgentOrchestratorConfig["getApprovalMode"] | undefined;
  readonly getTalkMode: AgentOrchestratorConfig["getTalkMode"] | undefined;
  readonly resolveAttachments: AgentOrchestratorConfig["resolveAttachments"];
  readonly searchProjectKnowledge: AgentOrchestratorConfig["searchProjectKnowledge"];
  readonly embedTexts: AgentOrchestratorConfig["embedTexts"];
  refreshToolsForContext?: (input: { query: string; reason: string }) => Promise<boolean>;
}

/** The orchestrator's own operations the phases call (private on the class; structurally satisfied when called with `this`). */
export interface OrchestratorControl {
  transitionTurn(phase: TurnPhase, reason?: string): void;
  beginSpineSubmit(): void;
  buildTodoTailReminder(options?: { suppress?: boolean }): string | undefined;
  discardVisibleAssistantTurn(
    reason?: DiscardReason,
    audit?: TurnDiscardAudit,
    silent?: boolean,
    recommitted?: boolean
  ): void;
  emitTurnEndedToClient(
    content: string,
    reasoningContent: string | undefined,
    toolCalls: ProviderToolCall[],
    ending?: import("../../../contracts/agent-state.js").TurnEnding
  ): void;
  invokeLoopRecovery(
    stuckOn: string,
    loopDescription: string | undefined,
    activeRole: ModelRole
  ): Promise<string>;
  /**
   * Records what the request just sent looked like, so side calls (context
   * bridge, loop-recovery analyst, web digest, research planner) can append to
   * the warm prefix instead of opening a second prompt family on the single
   * slot. See `agent/side-call/warm-side-call.ts`.
   */
  recordLiveTurnSurface(surface: import("../../side-call/warm-side-call.js").WarmTurnSurface): void;
  /** Last recorded live surface, or undefined before the first request. */
  getWarmTurnSurface(): import("../../side-call/warm-side-call.js").WarmTurnSurface | undefined;
  maybeRedirectWebCollectionDetour(input: {
    webIntent: import("../../task-harness/task-harness-types.js").SubmitWebIntent;
    toolCalls: ProviderToolCall[];
    webCollectionAlreadyRan: boolean;
    dynamicBrowserRecommended: boolean;
    usesStaticWebFetch: boolean;
    discardTurn: () => void;
  }): RecoveryEvent | null;
  maybeRefreshToolsForContext(reason: string, extraContext?: string): Promise<RecoveryEvent | null>;
  narratedUnregisteredTools(text: string): string[];
  nextRunControlKey(prefix: string): string;
  recordProvenanceNearMiss(
    toolName: string,
    score: number,
    sourceProvenanceClass: import("../../provenance/types.js").ProvenanceClass
  ): void;
  recordDeliverableFidelity(
    toolName: string,
    outcome: ToolOutcomePresentation,
    canonicalArguments?: string,
    resultContent?: string
  ): void;
  recordOutcomeAwareQaNudge(options: {
    subject: string;
    cause: string;
    fingerprint: import("../../verification-enablement.js").VerificationBlockerFingerprint;
    loopCtx: {
      qaBlockerFingerprints: Map<
        string,
        import("../../verification-enablement.js").VerificationBlockerFingerprint
      >;
      qaNudgeAbsoluteCounts: Map<string, number>;
    };
    stalledLimit?: number;
    absoluteLimit?: number;
  }): RecoveryEvent;
  recordRecovery(
    input: Omit<RecoveryEvent, "attempt" | "allowed" | "limit" | "scopeId">,
    limit: number,
    ceiling?: import("../recovery/recovery-engine.js").RecoveryCeiling
  ): RecoveryEvent;
  /** Read-only attempt count — lets a caller gate WITHOUT burning the budget. */
  recoveryCount(
    budgetKey: string,
    scope: import("../recovery/recovery-engine.js").RecoveryScope
  ): number;
  /** The one post-compaction step — call after EVERY structural compaction (summary absent for retention). */
  afterStructuralCompaction(bridgeSummary?: string, rehydrationMaxTokens?: number): Promise<void>;
  resetSubmitRecoveryBudget(budgetKey: string): void;
  clearPendingPermissionCallIds(): void;
  setRunControl(key: string, content: string, options?: RunControlOptions): void;
  setStatus(status: import("../types.js").OrchestratorStatus): void;
  withRunControls(messages: ProviderMessage[]): ProviderMessage[];
}

/**
 * The narrow surface of `AgentOrchestrator` that phase functions call instead
 * of `this`. Passed explicitly so dependencies are visible at the call site
 * (guard code cannot run somewhere in the loop unseen). `AgentOrchestrator`
 * satisfies this structurally; it does not need to `implements` it.
 */
export interface OrchestratorHost
  extends
    OrchestratorServices,
    OrchestratorRunState,
    OrchestratorSettings,
    OrchestratorCallbacks,
    OrchestratorControl {}

/** Recovery scope re-export so phase modules don't need a second import path. */
export type { RecoveryScope };

/**
 * The closure-variable inventory of `runLoop`, scoped to one submit. Created
 * once in `runLoop` before the turn loop starts; every phase function reads
 * and mutates it in place. Fields fall into two groups:
 *
 *  - Cross-turn (submit-scoped): survive every loop iteration
 *    (`cachedModelForRole`, `runFrozenToolSpecs*`, …).
 *  - Per-turn (iteration-scoped): recomputed by `assemble-request`/
 *    `stream-turn` each iteration and read by the phase(s) that follow in the
 *    SAME iteration. Stale values from a previous iteration are never read
 *    across a `retry_turn` because the next iteration starts at
 *    `assemble-request`, which repopulates them before anything downstream
 *    reads them again.
 */
export interface TurnContext {
  readonly role: ModelRole;
  readonly abortSignal: AbortSignal;
  readonly loopCtx: LoopTurnContext;
  readonly streamHandler: StreamHandler;
  readonly telemetryCallbacks: StreamTelemetryCallbacks;
  /**
   * This submit's shell-task owner scope (shell-task-owner.ts). Background-work
   * gates act only on tasks it started; absent → no task is considered owned.
   */
  readonly shellTaskOwner?: import("../../../tools/definitions/handlers/shell/shell-task-owner.js").ShellTaskOwner;

  // Whole-submit outcome bookkeeping, mutated by phases, read by runLoop.
  runBlocked: boolean;
  traceOutcome: "completed" | "cancelled" | "failed" | "blocked";

  // Cross-turn (submit-scoped) state.
  cachedModelForRole: { role: ModelRole; modelId: string; timestamp: number } | undefined;
  providerPayloadRejectionRetries: number;
  runFrozenToolSpecs: ProviderToolDefinition[] | undefined;
  runFrozenToolSpecsVersion: number;
  /** Last native/frozen schema hash — used to trace unexpected mid-run mutation. */
  runFrozenToolSchemaHash: string | undefined;
  calibrationModelId: string;
  calibrationEstimatedTokens: number;
  calibrationPromptChars: number;

  // Per-turn: populated by assemble-request, read by stream-turn.
  turnStart: number;
  /** Guard against double-counting a turn in the task budget. */
  taskBudgetObservedThisTurn: boolean;
  /** Host-reported usage for this turn only — never guessed from stream deltas. */
  lastProviderUsage: import("../usage-ledger.js").ProviderUsageReport | undefined;
  toolSpecs: ProviderToolDefinition[] | undefined;
  selectedModel: string;
  modelProfile: ModelRuntimeProfile;
  requestMessages: ProviderMessage[];
  contextBudget: number;
  completionMaxTokens: number;
  /** Per-turn steering — may flip via overflow recovery; drives prefill/tail only. */
  effectiveThinking: boolean;
  /**
   * Session-frozen value for `enable_thinking` / `chat_template_kwargs`.
   * Must not change mid-run or Utility→main returns break at byte 0.
   */
  sessionTemplateThinking: boolean;
  structuredToolModeThisTurn: boolean;
  /** Native history → the head this turn serves; a later `/compact` bridge reuses it. */
  renderLivePrefix?: ((messages: ProviderMessage[]) => ProviderMessage[]) | undefined;
  /** Dialect actually applied to this turn's request, if any. */
  inbandDialectThisTurn: import("../../dialect/dialect-types.js").Dialect | undefined;
  forceRequiredToolChoiceThisTurn: boolean;
  researchOnlyTurn: boolean;
  samplingParams: SamplingParams | undefined;
  chatSeed: number | undefined;

  // Per-turn: populated by stream-turn, read by execute-tools/finalize-turn.
  /**
   * Previous turn's rendered request view, for prefix-drift attribution.
   * Only populated while a trace recorder is attached.
   */
  lastRequestViewForPrefix?: import("../prefix-reuse.js").RequestView | undefined;
  totalOutputBeforeTurn: string;
  lastSubstantialDeliverableBeforeTurn: string;
}

/** Minimal shape StreamHandler's constructor expects for telemetry callbacks. */
export interface StreamTelemetryCallbacks {
  onPromptProgress: () => void;
  onPromptDone: () => void;
  onFirstToken: () => void;
  onCompletionTokens: () => void;
  onPromptTokens: (count: number) => void;
  onPromptCacheStats: (stats: { promptTokens: number; cachedTokens: number }) => void;
  onProviderUsage?: (usage: import("../usage-ledger.js").ProviderUsageReport) => void;
}

/**
 * Outcome of `stream-turn` (phases: streaming + interpreting). `turn_ready`
 * covers BOTH the tool-call and no-tool-call cases — `execute-tools.ts`
 * branches on `toolCalls.length`.
 */
export type StreamTurnOutcome =
  | RetryTurn
  | CompletedTurn
  | {
      kind: "turn_ready";
      toolCalls: ProviderToolCall[];
      content: string;
      reasoningContent: string | undefined;
    };

/**
 * Outcome of execute-tools (policy+executing+recording) / finalize-turn
 * (verifying+completing). `complete` covers every loop-ending case,
 * including "blocked" — the distinction is carried on `TurnContext.runBlocked`
 * (set by the phase before returning).
 */
export type TurnOutcome = RetryTurn | CompletedTurn;
