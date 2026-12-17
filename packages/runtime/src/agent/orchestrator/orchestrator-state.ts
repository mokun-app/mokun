/**
 * Instance state for `AgentOrchestrator` — every field the loop phases, delegates,
 * and bootstrap read or write, with the pre-bootstrap defaults.
 *
 * The façade (`../orchestrator.ts`) extends this and owns only lifecycle +
 * delegation. `bootstrapOrchestrator` overwrites most config-derived fields right
 * after this constructor runs.
 */

import type { OpenAICompatibleGateway } from "../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../provider/provider-types.js";
import type { ModelRole, PrepareServingModel } from "../../models/types.js";
import type { ModelRuntimeProfile } from "../../models/model-runtime-profile.js";
import { AgentEventEmitter } from "../events.js";
import { StreamAccumulator } from "../stream-accumulator.js";
import { ToolRegistry } from "../tool-registry.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import type { ModelSelectionResult } from "../sub-agent.js";
import type { ToolOutcomePresentation } from "../airlock/types.js";
import type { HarnessPolicyEngine } from "../policy/policy-engine.js";
import { UntrustedContentLedger } from "../provenance/untrusted-content-ledger.js";
import { ThrashStrictnessAccumulator } from "../thrash-strictness-accumulator.js";
import type { AgentOrchestratorConfig } from "./types.js";
import { PromptStabilityMonitor } from "./prompt-stability.js";
import type { TurnStateMachine } from "./turn-state-machine.js";
import type { RecoveryEngine } from "./recovery-engine.js";
import type { ControlDelivery } from "./run-control-delivery.js";
import { LoopGuard } from "./loop-guards.js";
import type { HistoryManager } from "./history-manager.js";
import type { SubAgentHandler } from "./sub-agent-handler.js";
import { SubAgentResultCompactor } from "./sub-agent-results.js";
import { DialectLatchState } from "./host-dialect-state.js";
import { RunHandleState } from "./host-run-state.js";
import { SubmitCounterState } from "./host-submit-counters-state.js";
import { SubmitInputState } from "./host-submit-input-state.js";
import { ToolSurfaceState } from "./host-tool-surface-state.js";
import type { RunControlEntry } from "./phases/types.js";
import {
  MAX_LOOP_RECOVERIES,
  MAX_STREAM_REPETITION_RETRIES
} from "./orchestrator-facade-helpers.js";

export abstract class AgentOrchestratorState {
  readonly id: string;
  readonly eventEmitter: AgentEventEmitter;
  readonly registry: ToolRegistry = new ToolRegistry();

  systemPrompt: string;
  toolContextReminder: string | undefined;
  readonly acc = new StreamAccumulator();

  maxTurns: number;
  middlewares: ToolMiddleware[];
  gateway: ProviderGateway | OpenAICompatibleGateway;
  gatewayForRole: ((role: ModelRole) => ProviderGateway | OpenAICompatibleGateway) | undefined;
  modelForRole: (role: ModelRole) => Promise<ModelSelectionResult>;
  enableThinking: boolean;
  readonly reasoningEffort:
    | "none"
    | "minimal"
    | "low"
    | "medium"
    | "high"
    | "xhigh"
    | "max"
    | undefined;
  readonly submitInput = new SubmitInputState();

  history!: HistoryManager;
  loopGuard = new LoopGuard();
  readonly submitCounters = new SubmitCounterState();
  refreshToolsForContext?: (input: { query: string; reason: string }) => Promise<boolean>;
  get maxLoopRecoveries(): number {
    return MAX_LOOP_RECOVERIES;
  }
  get maxStreamRepetitionRetries(): number {
    return MAX_STREAM_REPETITION_RETRIES;
  }
  subAgentHandler!: SubAgentHandler;
  readonly subAgentResultCompactor = new SubAgentResultCompactor();
  readonly hookRunner: AgentOrchestratorConfig["hookRunner"];
  readonly onTaskHarnessContext: AgentOrchestratorConfig["onTaskHarnessContext"];

  readonly toolSurface = new ToolSurfaceState();
  readonly promptStability = new PromptStabilityMonitor();
  readonly run = new RunHandleState();
  /** Session-scoped scaffold thrash bump — snapshots into each submit's loop ctx. */
  readonly thrashStrictnessAccumulator = new ThrashStrictnessAccumulator();
  /** Exit-0 package-manager install seen this session (scaffold-established). */
  sessionSuccessfulToolchainInstall = false;

  modelProfileCache = new Map<string, ModelRuntimeProfile>();
  readonly _filesCreatedBySubAgents = new Set<string>();
  readonly dialect = new DialectLatchState();
  readonly workspaceRoot: string;
  readonly sessionId: string;
  readonly responseMode: "chat" | "code";
  getMaxConcurrentSubAgents: () => number;
  getSubAgentsEnabled: () => boolean;
  forkSkillCall: AgentOrchestratorConfig["forkSkillCall"];
  resolveCapabilityCall: AgentOrchestratorConfig["resolveCapabilityCall"];
  readonly getTodos:
    | (() => Array<{ status: string; content: string; obligationEpochId?: string }>)
    | undefined;
  readonly getActiveTodoObligationEpochId: (() => string | null) | undefined;
  readonly getMaxPromptTokens: (() => number | undefined) | undefined;
  getServedContextTokens: ((role?: ModelRole, modelId?: string) => number | undefined) | undefined;
  readonly prepareServingModel: PrepareServingModel | undefined;
  readonly getWorkingFolder: (() => string | null) | undefined;
  readonly sessionShellGrants: AgentOrchestratorConfig["sessionShellGrants"];
  readonly getReadRoots: (() => string[]) | undefined;
  readonly getSkillWorkspacePolicy: AgentOrchestratorConfig["getSkillWorkspacePolicy"] | undefined;
  readonly getModelReliabilityTierOverride:
    | AgentOrchestratorConfig["getModelReliabilityTierOverride"]
    | undefined;
  readonly getLiveProviderContext: AgentOrchestratorConfig["getLiveProviderContext"] | undefined;
  readonly takeSteerMessages: AgentOrchestratorConfig["takeSteerMessages"] | undefined;
  readonly hasSteerMessages: AgentOrchestratorConfig["hasSteerMessages"] | undefined;
  readonly runStopHook: AgentOrchestratorConfig["runStopHook"] | undefined;
  readonly getApprovalMode: AgentOrchestratorConfig["getApprovalMode"] | undefined;
  readonly getTalkMode: AgentOrchestratorConfig["getTalkMode"] | undefined;
  resolveAttachments: AgentOrchestratorConfig["resolveAttachments"];
  readonly traceRecorder: AgentOrchestratorConfig["traceRecorder"];
  /** A permission controller is wired, so `ask` verdicts can reach a human. */
  readonly hasPermissionChannel: boolean;
  searchProjectKnowledge: AgentOrchestratorConfig["searchProjectKnowledge"];
  embedTexts: AgentOrchestratorConfig["embedTexts"] = undefined;
  readonly finalQaGateMode: NonNullable<AgentOrchestratorConfig["finalQaGateMode"]>;
  readonly preRunTree: AgentOrchestratorConfig["preRunTree"] = undefined;
  // The three engines, `history` and `subAgentHandler` are built by `instance-bootstrap.ts` right after construction.
  readonly turnState!: TurnStateMachine;
  readonly recoveryEngine!: RecoveryEngine;
  readonly policyEngine!: HarnessPolicyEngine;
  readonly pendingPermissionCallIds = new Set<string>();
  readonly unresolvedPartialDeliverables = new Map<string, ToolOutcomePresentation>();
  readonly untrustedContentLedger: UntrustedContentLedger;
  readonly activeRunControls = new Map<string, RunControlEntry>();
  readonly controlDeliveries = new Map<string, ControlDelivery>();

  /** Pre-bootstrap defaults; `bootstrapOrchestrator` replaces the config-derived ones. */
  protected constructor(config: AgentOrchestratorConfig) {
    this.id = "";
    this.untrustedContentLedger = config.untrustedContentLedger ?? new UntrustedContentLedger();
    this.gateway = config.gateway;
    this.systemPrompt = config.systemPrompt;
    this.maxTurns = 0;
    this.middlewares = [];
    this.modelForRole = config.modelForRole;
    this.eventEmitter = new AgentEventEmitter();
    this.workspaceRoot = process.cwd();
    this.sessionId = "";
    this.responseMode = "code";
    this.getMaxConcurrentSubAgents = () => 0;
    this.getSubAgentsEnabled = () => false;
    this.forkSkillCall = undefined;
    this.resolveCapabilityCall = undefined;
    // An `ask` path-boundary verdict is only answerable when a controller exists;
    // otherwise the pre-guard has to keep refusing it itself.
    this.hasPermissionChannel = Boolean(config.permissionPolicy && config.permissionController);
    this.finalQaGateMode = "off";
    this.enableThinking = true;
    this.onTaskHarnessContext = config.onTaskHarnessContext;
    this.getSkillWorkspacePolicy = config.getSkillWorkspacePolicy;
    this.getModelReliabilityTierOverride = config.getModelReliabilityTierOverride;
    this.getLiveProviderContext = config.getLiveProviderContext;
    this.takeSteerMessages = config.takeSteerMessages;
    this.hasSteerMessages = config.hasSteerMessages;
    this.runStopHook = config.runStopHook;
    this.getApprovalMode = config.getApprovalMode;
    this.getTalkMode = config.getTalkMode;
    this.resolveAttachments = config.resolveAttachments;
  }
}
