/**
 * Constructor-time wiring for `AgentOrchestrator` — history, spine, tools, middleware.
 */

import { buildCompactionFacts } from "./compaction-facts.js";
import { currentToolWorkspace } from "../../tools/tool-workspace-scope.js";
import { currentSubAgentWorker } from "../../tools/definitions/handlers/shell/shell-task-owner.js";
import { randomUUID } from "node:crypto";

import { toRegisteredTool, type RegisteredTool } from "../tool-registry.js";
import { AgentEventEmitter } from "../events.js";
import { HistoryManager } from "./history-manager.js";
import { resolveDefaultCompactionThreshold } from "./prompt-compaction-policy.js";
import type { UntrustedContentLedger } from "../provenance/untrusted-content-ledger.js";
import { SubAgentHandler } from "./sub-agent-handler.js";
import { resolveSubAgentConcurrency } from "./concurrency.js";
import { TurnStateMachine } from "./turn-state-machine.js";
import { RecoveryEngine } from "./recovery-engine.js";
import { HarnessPolicyEngine } from "../policy/policy-engine.js";
import { createPermissionMiddleware } from "../permission-middleware.js";
import { withShellReach, type PermissionAskHostContext } from "../permission-ask-policy.js";
import { assessUntrustedFlowAskReason } from "../provenance/data-flow-ask.js";
import { HELD_BY_SANDBOX_REASON } from "../provenance/shell-high-risk-action.js";
import { type HighRiskAssessment } from "../provenance/high-risk-action-guard.js";
import { provenanceEmbeddingProvider } from "../provenance/provenance-embedding-provider.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { resolveToolRiskMapForWriteReview } from "./tool-risk-map.js";
import {
  defaultStreamRecordingPath,
  wrapGatewayWithStreamRecording
} from "../loop-scenarios/stream-recording-tap.js";
import { decayDialectLatchAfterCompaction } from "./reset-submit-scoped-state.js";
import { DEFAULT_AGENT_MAX_TURNS } from "../theme-settings.js";
import type { AgentOrchestratorConfig } from "./types.js";
import type { RecoveryEvent } from "./recovery-engine.js";
import type { StreamAccumulator } from "../stream-accumulator.js";
import type { DialectLatchState } from "./host-dialect-state.js";
import type { RunHandleHost, RunHandleState } from "./host-run-state.js";
import type { SubmitInputHost, SubmitInputState } from "./host-submit-input-state.js";
import type { ToolSurfaceState } from "./host-tool-surface-state.js";

export interface OrchestratorBootstrapTarget {
  id: string;
  gateway: AgentOrchestratorConfig["gateway"];
  gatewayForRole: AgentOrchestratorConfig["gatewayForRole"];
  systemPrompt: string;
  maxTurns: number;
  readonly dialect: DialectLatchState;
  middlewares: AgentOrchestratorConfig["middlewares"];
  modelForRole: AgentOrchestratorConfig["modelForRole"];
  eventEmitter: AgentEventEmitter;
  readonly toolSurface: ToolSurfaceState;
  hookRunner: AgentOrchestratorConfig["hookRunner"];
  enableThinking: boolean;
  reasoningEffort: AgentOrchestratorConfig["reasoning_effort"];
  readonly acc: Pick<StreamAccumulator, "takeContinuation">;
  workspaceRoot: string;
  sessionId: string;
  responseMode: NonNullable<AgentOrchestratorConfig["responseMode"]>;
  getMaxConcurrentSubAgents: () => number;
  getSubAgentsEnabled: () => boolean;
  forkSkillCall: AgentOrchestratorConfig["forkSkillCall"];
  resolveCapabilityCall: AgentOrchestratorConfig["resolveCapabilityCall"];
  getTodos: AgentOrchestratorConfig["getTodos"];
  getActiveTodoObligationEpochId: AgentOrchestratorConfig["getActiveTodoObligationEpochId"];
  getMaxPromptTokens: AgentOrchestratorConfig["getMaxPromptTokens"];
  getServedContextTokens: AgentOrchestratorConfig["getServedContextTokens"];
  prepareServingModel: AgentOrchestratorConfig["prepareServingModel"];
  getWorkingFolder: AgentOrchestratorConfig["getWorkingFolder"];
  sessionShellGrants: AgentOrchestratorConfig["sessionShellGrants"];
  getReadRoots: AgentOrchestratorConfig["getReadRoots"];
  traceRecorder: AgentOrchestratorConfig["traceRecorder"];
  finalQaGateMode: NonNullable<AgentOrchestratorConfig["finalQaGateMode"]>;
  preRunTree: AgentOrchestratorConfig["preRunTree"];
  searchProjectKnowledge: AgentOrchestratorConfig["searchProjectKnowledge"];
  embedTexts: AgentOrchestratorConfig["embedTexts"];
  turnState: TurnStateMachine;
  recoveryEngine: RecoveryEngine;
  policyEngine: HarnessPolicyEngine;
  history: HistoryManager;
  readonly untrustedContentLedger: UntrustedContentLedger;
  subAgentHandler: SubAgentHandler;
  registry: { register(tool: RegisteredTool): void };
  readonly submitInput: SubmitInputState;
  readonly run: RunHandleState;
}

export function bootstrapOrchestrator(
  target: OrchestratorBootstrapTarget,
  config: AgentOrchestratorConfig
): void {
  assignConfigFields(target, config);
  assignRunSettings(target, config);
  createSpineEngines(target, config);
  createHistory(target, config);
  wireHistoryHooks(target, config);

  if (config.initialMessages) {
    target.history.setHistory(config.initialMessages);
  }

  createSubAgentHandler(target, config);
  registerConfigTools(target, config);
}

/** Identity, gateway and the per-instance settings read straight from config. */
function assignConfigFields(
  target: OrchestratorBootstrapTarget,
  config: AgentOrchestratorConfig
): void {
  target.id = config.id ?? `agent-${randomUUID().slice(0, 8)}`;
  target.gateway = config.gateway;
  if (process.env.MOKUN_RECORD_STREAM === "1" && target.gateway) {
    // Manual dev action: record real chunk sequences as replayable
    // fixtures. Zero cost when the env var is unset.
    const recordingRoot = config.workspaceRoot ?? process.cwd();
    target.gateway = wrapGatewayWithStreamRecording(
      target.gateway,
      defaultStreamRecordingPath(recordingRoot),
      recordingRoot
    );
  }
  target.gatewayForRole = config.gatewayForRole;
  target.systemPrompt = config.systemPrompt;
  target.maxTurns = config.maxTurns ?? DEFAULT_AGENT_MAX_TURNS;
  target.middlewares = config.middlewares ?? [];
  target.modelForRole = config.modelForRole;
  target.eventEmitter = config.eventEmitter ?? new AgentEventEmitter();
  target.toolSurface.setSubAgentTools(config.subAgentTools);
  target.hookRunner = config.hookRunner;
  target.enableThinking = config.enable_thinking ?? true;
  target.reasoningEffort = config.reasoning_effort;
  target.submitInput.setReasoningDisableEffort(config.reasoningDisableEffort);
  target.toolSurface.clearStaleAfterCompaction();
  target.workspaceRoot = config.workspaceRoot ?? process.cwd();
  target.sessionId = config.sessionId ?? "";
  target.responseMode = config.responseMode ?? "code";
  target.getMaxConcurrentSubAgents =
    config.getMaxConcurrentSubAgents ??
    (() => resolveSubAgentConcurrency(config.maxConcurrentSubAgents));
  target.getSubAgentsEnabled = config.getSubAgentsEnabled ?? (() => true);
  target.forkSkillCall = config.forkSkillCall;
  target.resolveCapabilityCall = config.resolveCapabilityCall;
  target.getTodos = config.getTodos;
  target.getActiveTodoObligationEpochId = config.getActiveTodoObligationEpochId;
  target.getMaxPromptTokens = config.getMaxPromptTokens;
  target.getServedContextTokens = config.getServedContextTokens;
  target.prepareServingModel = config.prepareServingModel;
  target.getWorkingFolder = config.getWorkingFolder;
  target.sessionShellGrants = config.sessionShellGrants;
  target.getReadRoots = config.getReadRoots;
}

/** Run-wide gate settings and per-run services. */
function assignRunSettings(
  target: OrchestratorBootstrapTarget,
  config: AgentOrchestratorConfig
): void {
  // Product default is proportional: post-write verification covers every
  // write; only the existing major evidence tier also runs the final Done gate.
  target.finalQaGateMode = config.finalQaGateMode ?? "proportional";
  target.preRunTree = config.preRunTree;
  target.searchProjectKnowledge = config.searchProjectKnowledge;
  target.embedTexts = config.embedTexts;
  target.submitInput.setGoalThisSubmit(false);
  target.traceRecorder = config.traceRecorder;
}

/** Turn state machine, recovery and policy engines, each reporting to the trace. */
function createSpineEngines(
  target: OrchestratorBootstrapTarget,
  config: AgentOrchestratorConfig
): void {
  target.turnState = new TurnStateMachine((transition) => {
    target.traceRecorder?.record({
      type: "state_transition",
      submitId: target.submitInput.traceSubmitId,
      agentId: target.id,
      from: transition.from,
      to: transition.to,
      valid: transition.valid,
      ...(transition.reason ? { reason: transition.reason } : {})
    });
    target.eventEmitter.emit({
      type: "turn_phase",
      orchestratorId: target.id,
      phase: transition.to
    });
  });

  target.recoveryEngine = new RecoveryEngine((event: RecoveryEvent) => {
    target.traceRecorder?.record({
      type: "recovery",
      submitId: target.submitInput.traceSubmitId,
      event
    });
    config.onRecoveryEvent?.(event);
  });

  target.policyEngine = new HarnessPolicyEngine((decision) => {
    config.onPolicyDecision?.(decision);
  });
}

/** The history manager, sized by the configured compaction threshold or the prompt budget. */
function createHistory(target: OrchestratorBootstrapTarget, config: AgentOrchestratorConfig): void {
  const configuredPromptBudget = config.getMaxPromptTokens?.();
  const defaultCompactionThreshold = resolveDefaultCompactionThreshold(configuredPromptBudget);
  if (
    config.compactionThreshold === undefined &&
    !(configuredPromptBudget && configuredPromptBudget > 0)
  ) {
    console.warn(
      `[orchestrator] no compactionThreshold and no prompt budget at construction — falling back to ${defaultCompactionThreshold} tokens (default window until discovery)`
    );
  }

  target.history = new HistoryManager(
    target.id,
    target.eventEmitter,
    target.gateway,
    target.modelForRole,
    config.compactionThreshold ?? defaultCompactionThreshold,
    config.imagePolicy,
    config.memoryInjector,
    target.gatewayForRole,
    () => target.toolSurface.lastLiveTurnSurface
  );
}

/** History callbacks that reach state history-manager.ts cannot import. */
function wireHistoryHooks(
  target: OrchestratorBootstrapTarget,
  config: AgentOrchestratorConfig
): void {
  target.history.assistantContinuationSource = () => target.acc.takeContinuation();
  target.history.compactionFactsSource = () => buildCompactionFacts(target.run.activeLoopCtx);
  target.history.activeSkillIdsSource = config.getActiveSkillIds;
  const hookRunner = config.hookRunner;
  if (hookRunner) {
    target.history.preCompactHookSource = async (trigger) => {
      const result = await hookRunner.run("PreCompact", {
        cwd: target.workspaceRoot,
        session_id: target.sessionId,
        matcher: trigger,
        trigger
      });
      if (result.systemMessage) console.info(`[hooks] PreCompact: ${result.systemMessage}`);
    };
  }

  // An already-sent message that changed bytes is a KV-cache loss, not a
  // cosmetic detail: the log restores it, and the trace records that it had to.
  target.history.onPrefixDivergence = (divergence) => {
    target.traceRecorder?.record({
      type: "state_transition",
      submitId: target.submitInput.traceSubmitId,
      agentId: target.id,
      from: "assembling",
      to: "assembling",
      valid: false,
      reason: `prefix_divergence:index=${divergence.index}:pinned=${divergence.pinnedCount}:sent=${divergence.sentCount}`
    });
  };

  // Whoever removes context pays for getting it back. Compaction and
  // payload retention both tell the model to re-read — the
  // guard counters that punish re-reading live on LoopTurnContext, which
  // history-manager.ts cannot import, so the reset happens here.
  target.history.onContextRemoved = (event) => {
    target.run.activeLoopCtx?.noteContextRemoved();
    const compactionProvenance =
      event.kind === "compaction" ? target.history.getCompactionProvenance() : null;
    target.traceRecorder?.record({
      type: "state_transition",
      submitId: target.submitInput.traceSubmitId,
      agentId: target.id,
      from: "assembling",
      to: "assembling",
      valid: true,
      reason: `context_removed:${event.kind}:${event.reason}`,
      ...(compactionProvenance ? { artifactId: compactionProvenance.bridgeFingerprint } : {})
    });
    // Context Epoch ambient baseline resets on compaction commit.
    // Retention removals do not open a new Context Epoch.
    if (event.kind === "compaction") {
      decayDialectLatchAfterCompaction(target);
      target.toolSurface.markStaleAfterCompaction();
      config.onHistoryCompacted?.();
    }
  };
}

/** The sub-agent handler, sharing this instance's gateway, middlewares and hooks. */
function createSubAgentHandler(
  target: OrchestratorBootstrapTarget,
  config: AgentOrchestratorConfig
): void {
  target.subAgentHandler = new SubAgentHandler(
    target.id,
    target.eventEmitter,
    target.gateway,
    target.modelForRole,
    target.toolSurface.subAgentTools,
    config.workspaceRoot,
    config.getMaxPromptTokens,
    target.gatewayForRole,
    target.prepareServingModel,
    target.middlewares,
    () => target.getMaxConcurrentSubAgents(),
    config.getSkillsContext,
    target.sessionId
  );
  if (config.hookRunner) target.subAgentHandler.hookRunner = config.hookRunner;
  if (config.resolveCapabilityCall) {
    target.subAgentHandler.resolveCapabilityCall = config.resolveCapabilityCall;
  }
  if (config.subAgentDefinitions) target.subAgentHandler.definitions = config.subAgentDefinitions;
  if (config.subAgentWorktreeMerge) {
    target.subAgentHandler.worktreeMerge = config.subAgentWorktreeMerge;
  }
}

/** Registers the config's tools on the instance registry. */
function registerConfigTools(
  target: OrchestratorBootstrapTarget,
  config: AgentOrchestratorConfig
): void {
  for (const t of config.tools) target.registry.register(toRegisteredTool(t));
}

/** The host's ask context with the reach of this chat's shell: its working folder and granted write folders. */
function hostContextWithShellReach(
  getContext: () => PermissionAskHostContext,
  config: Pick<AgentOrchestratorConfig, "getWorkingFolder" | "getWriteRoots">
): () => PermissionAskHostContext {
  return () => {
    const folder = config.getWorkingFolder?.();
    return withShellReach(getContext(), folder ? [folder] : [], config.getWriteRoots?.());
  };
}

/** Trace sink for one data-flow decision on a call: asked of the user, or held by the closed OS sandbox. */
function flowDecisionRecorder(
  target: Pick<OrchestratorBootstrapTarget, "traceRecorder"> & SubmitInputHost<"traceSubmitId">,
  toolCall: ProviderToolCall,
  decision: "ask" | "pass"
): (hit: { subject: string; assessment: HighRiskAssessment }) => void {
  return ({ subject, assessment }) =>
    target.traceRecorder?.record({
      type: "policy_decision",
      submitId: target.submitInput.traceSubmitId,
      callId: toolCall.id,
      toolName: toolCall.function.name,
      layer: "guard",
      decision,
      guardId: "untrusted_content_in_high_risk_action",
      subject,
      reason:
        decision === "ask" ? "action reuses externally sourced content" : HELD_BY_SANDBOX_REASON,
      artifactId: "untrusted_content_in_high_risk_action",
      overlapRatio: assessment.overlapRatio,
      ...(assessment.semanticOverlap !== undefined
        ? { semanticOverlap: assessment.semanticOverlap }
        : {}),
      sourceProvenanceClass: assessment.sourceProvenanceClass
    });
}

type PermissionWiringTarget = Pick<
  OrchestratorBootstrapTarget,
  | "middlewares"
  | "traceRecorder"
  | "policyEngine"
  | "history"
  | "untrustedContentLedger"
  | "workspaceRoot"
> &
  RunHandleHost<"activeLoopCtx"> &
  SubmitInputHost<"traceSubmitId">;

/** A permission answer settles the call's content offer and lands on the guard plane and the trace. */
function recordPermissionDecision(
  target: PermissionWiringTarget,
  {
    toolCall,
    decision,
    reason
  }: { toolCall: ProviderToolCall; decision: "ask" | "allow" | "deny"; reason: string }
): void {
  const ledger = target.untrustedContentLedger;
  if (reason === "user-approved") ledger.settleOffer(toolCall.id, true);
  else if (decision === "deny") ledger.settleOffer(toolCall.id, false);
  // The `permission_gate` guard puts the one plane where a human is in the
  // loop into the policy layer too: a `GuardIncident` and a trace row that joins with the guard
  // decisions around it. Like `path_boundary`, the middleware still OWNS
  // the answer, the engine just gets to see it.
  const guardDecision = target.policyEngine?.evaluate({
    guardId: "permission_gate",
    subject: toolCall.function.name,
    refusal: { code: "permission_gate", body: reason },
    permission: { reason }
  });
  const subAgent = currentSubAgentWorker();
  target.traceRecorder?.record({
    type: "policy_decision",
    submitId: target.submitInput.traceSubmitId,
    callId: toolCall.id,
    toolName: toolCall.function.name,
    ...(subAgent ? { agentId: subAgent.id } : {}),
    layer: "permission",
    decision: decision === "ask" ? "await_authorization" : decision,
    reason,
    ...(guardDecision ? { guardId: guardDecision.guardId } : {}),
    ...(guardDecision?.incident ? { incident: guardDecision.incident.reason } : {})
  });
}

export function wirePermissionMiddleware(
  target: PermissionWiringTarget,
  config: AgentOrchestratorConfig,
  hooks: { onSuspend: (toolCallId: string) => void; onResume: (toolCallId: string) => void }
): void {
  if (!config.permissionPolicy || !config.permissionController) return;
  const riskMap = resolveToolRiskMapForWriteReview(config.writeReviewMode);
  const ledger = target.untrustedContentLedger;
  target.middlewares!.push(
    createPermissionMiddleware(
      config.permissionPolicy,
      config.permissionController,
      riskMap,
      (event) => recordPermissionDecision(target, event),
      ({ toolCall, suspended }) => {
        if (suspended) hooks.onSuspend(toolCall.id);
        else hooks.onResume(toolCall.id);
      },
      ({ pathPrefix, access }) => config.onRememberPermissionPath?.(pathPrefix, access),
      config.workspaceRoot,
      config.getWorkingFolder
        ? () => {
            const folder = config.getWorkingFolder?.();
            return folder ? [folder] : [];
          }
        : undefined,
      config.resolveToolRisk,
      config.getPermissionAskContext &&
        hostContextWithShellReach(config.getPermissionAskContext, config),
      config.hookRunner || config.isCallApproved
        ? (toolCallId, args) =>
            config.isCallApproved?.(toolCallId) === true ||
            config.hookRunner?.hookAllowed(toolCallId, args) === true
        : undefined,
      ({ rule }) => config.onRememberPermissionRule?.(rule),
      (toolCall: ProviderToolCall, { shellSandboxClosed, shellNetworkClosed, ownServerOrigins }) =>
        assessUntrustedFlowAskReason({
          ledger,
          provider: provenanceEmbeddingProvider(),
          trustedMessages: target.history.getHistory(),
          toolCall,
          shellSandboxClosed,
          shellNetworkClosed,
          ownServerOrigins,
          grantedHosts: config.sessionShellGrants?.granted().hosts ?? [],
          workspaceRoot: currentToolWorkspace()?.root ?? target.workspaceRoot,
          onAsk: flowDecisionRecorder(target, toolCall, "ask"),
          onHeld: flowDecisionRecorder(target, toolCall, "pass")
        }),
      config.getReadRoots,
      config.getWriteRoots,
      config.sessionShellGrants
    )
  );
}
