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
import { RecoveryEngine } from "../turn/run/recovery-engine.js";
import { HarnessPolicyEngine } from "../policy/policy-engine.js";
import { decayDialectLatchAfterCompaction } from "./reset-submit-scoped-state.js";
import { DEFAULT_AGENT_MAX_TURNS } from "../../settings/app-settings.js";
import type { AgentOrchestratorConfig } from "./types.js";
import type { RecoveryEvent } from "../turn/run/recovery-engine.js";
import type {
  OrchestratorBootstrapTarget,
  OrchestratorConfigFields,
  OrchestratorParts
} from "./instance-bootstrap-types.js";

/** The values the constructor assigns before anything is built from them. */
export function createOrchestratorFields(
  config: AgentOrchestratorConfig
): OrchestratorConfigFields {
  return {
    id: config.id ?? `agent-${randomUUID().slice(0, 8)}`,
    gateway: config.gateway,
    gatewayForRole: config.gatewayForRole,
    systemPrompt: config.systemPrompt,
    maxTurns: config.maxTurns ?? DEFAULT_AGENT_MAX_TURNS,
    middlewares: config.middlewares ?? [],
    modelForRole: config.modelForRole,
    eventEmitter: config.eventEmitter ?? new AgentEventEmitter(),
    enableThinking: config.enable_thinking ?? true,
    reasoningEffort: config.reasoning_effort,
    workspaceRoot: config.workspaceRoot ?? process.cwd(),
    sessionId: config.sessionId ?? "",
    responseMode: config.responseMode ?? "code",
    // Product default is proportional: post-write verification covers every
    // write; only the existing major evidence tier also runs the final Done gate.
    finalQaGateMode: config.finalQaGateMode ?? "proportional",
    preRunTree: config.preRunTree,
    embedTexts: config.embedTexts,
    traceRecorder: config.traceRecorder
  };
}

export function bootstrapOrchestrator(
  target: OrchestratorBootstrapTarget,
  config: AgentOrchestratorConfig
): OrchestratorParts {
  primeStateUnits(target, config);
  const engines = createSpineEngines(target, config);
  const history = createHistory(target, config);
  wireHistoryHooks(target, history, config);

  if (config.initialMessages) {
    history.setHistory(config.initialMessages);
  }

  const subAgentHandler = createSubAgentHandler(target, config);
  registerConfigTools(target, config);
  return { ...engines, history, subAgentHandler };
}

/** The config's starting values of the instance's state units. */
function primeStateUnits(
  target: OrchestratorBootstrapTarget,
  config: AgentOrchestratorConfig
): void {
  target.toolSurface.setSubAgentTools(config.subAgentTools);
  target.submitInput.setReasoningDisableEffort(config.reasoningDisableEffort);
  target.toolSurface.clearStaleAfterCompaction();
  target.submitInput.setGoalThisSubmit(false);
}

/** Turn state machine, recovery and policy engines, each reporting to the trace. */
function createSpineEngines(
  target: OrchestratorBootstrapTarget,
  config: AgentOrchestratorConfig
): Pick<OrchestratorParts, "turnState" | "recoveryEngine" | "policyEngine"> {
  const turnState = new TurnStateMachine((transition) => {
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

  const recoveryEngine = new RecoveryEngine((event: RecoveryEvent) => {
    target.traceRecorder?.record({
      type: "recovery",
      submitId: target.submitInput.traceSubmitId,
      event
    });
    config.onRecoveryEvent?.(event);
  });

  const policyEngine = new HarnessPolicyEngine((decision) => {
    config.onPolicyDecision?.(decision);
  });
  return { turnState, recoveryEngine, policyEngine };
}

/** The history manager, sized by the configured compaction threshold or the prompt budget. */
function createHistory(
  target: OrchestratorBootstrapTarget,
  config: AgentOrchestratorConfig
): HistoryManager {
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

  return new HistoryManager(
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
  history: HistoryManager,
  config: AgentOrchestratorConfig
): void {
  history.assistantContinuationSource = () => target.acc.takeContinuation();
  history.compactionFactsSource = () => buildCompactionFacts(target.run.activeLoopCtx);
  history.activeSkillIdsSource = config.getActiveSkillIds;
  const hookRunner = config.hookRunner;
  if (hookRunner) {
    history.preCompactHookSource = async (trigger) => {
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
  history.onPrefixDivergence = (divergence) => {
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
  history.onContextRemoved = (event) => {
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
): SubAgentHandler {
  const handler = new SubAgentHandler(
    target.id,
    target.eventEmitter,
    target.gateway,
    target.modelForRole,
    target.toolSurface.subAgentTools,
    config.workspaceRoot,
    config.getMaxPromptTokens,
    target.gatewayForRole,
    target.owner.prepareServingModel,
    target.middlewares,
    config.getSkillsContext,
    target.sessionId
  );
  if (config.hookRunner) handler.hookRunner = config.hookRunner;
  if (config.resolveCapabilityCall) {
    handler.resolveCapabilityCall = config.resolveCapabilityCall;
  }
  if (config.subAgentDefinitions) handler.definitions = config.subAgentDefinitions;
  handler.modelServing = config.subAgentModels;
  handler.getServedContextTokens = config.getServedContextTokens;
  if (config.subAgentWorktreeMerge) {
    handler.worktreeMerge = config.subAgentWorktreeMerge;
  }
  return handler;
}

/** Registers the config's tools on the instance registry. */
function registerConfigTools(
  target: OrchestratorBootstrapTarget,
  config: AgentOrchestratorConfig
): void {
  for (const t of config.tools) target.registry.register(toRegisteredTool(t));
}
