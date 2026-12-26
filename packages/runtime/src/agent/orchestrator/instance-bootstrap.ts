/**
 * Constructor-time wiring for `AgentOrchestrator` — history, spine, tools, middleware.
 */

import { buildCompactionFacts } from "./compaction-facts.js";
import { randomUUID } from "node:crypto";

import { toRegisteredTool } from "../tool-registry.js";
import { AgentEventEmitter } from "../events.js";
import { HistoryManager } from "./history/history-manager.js";
import { resolveDefaultCompactionThreshold } from "../turn/history/prompt-compaction-policy.js";
import { SubAgentHandler } from "./sub-agent-handler.js";
import { TurnStateMachine } from "./turn-state-machine.js";
import { RecoveryEngine } from "./recovery/recovery-engine.js";
import { HarnessPolicyEngine } from "../policy/policy-engine.js";
import { decayDialectLatchAfterCompaction } from "./reset-submit-scoped-state.js";
import { DEFAULT_AGENT_MAX_TURNS } from "../../settings/app-settings.js";
import type { AgentOrchestratorConfig } from "./types.js";
import type { RecoveryEvent } from "./recovery/recovery-engine.js";
import { type OrchestratorBootstrapTarget } from "./instance-bootstrap-types.js";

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
  target.forkSkillCall = config.forkSkillCall;
  target.resolveCapabilityCall = config.resolveCapabilityCall;
  target.getTodos = config.getTodos;
  target.getActiveTodoObligationEpochId = config.getActiveTodoObligationEpochId;
  target.getMaxPromptTokens = config.getMaxPromptTokens;
  target.getServedContextTokens = config.getServedContextTokens;
  target.prepareServingModel = config.prepareServingModel;
  target.getWorkingFolder = config.getWorkingFolder;
  target.restateSessionContext = config.restateSessionContext;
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
    config.getSkillsContext,
    target.sessionId
  );
  if (config.hookRunner) target.subAgentHandler.hookRunner = config.hookRunner;
  if (config.resolveCapabilityCall) {
    target.subAgentHandler.resolveCapabilityCall = config.resolveCapabilityCall;
  }
  if (config.subAgentDefinitions) target.subAgentHandler.definitions = config.subAgentDefinitions;
  target.subAgentHandler.modelServing = config.subAgentModels;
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
