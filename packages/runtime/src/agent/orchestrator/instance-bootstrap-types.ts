import type { RegisteredTool } from "../tool-registry.js";
import type { AgentEventEmitter } from "../events.js";
import type { HistoryManager } from "./history/history-manager.js";
import type { UntrustedContentLedger } from "../provenance/untrusted-content-ledger.js";
import type { SubAgentHandler } from "./sub-agent-handler.js";
import type { TurnStateMachine } from "./turn-state-machine.js";
import type { RecoveryEngine } from "../turn/run/recovery-engine.js";
import type { HarnessPolicyEngine } from "../policy/policy-engine.js";
import type { AgentOrchestratorConfig } from "./types.js";
import type { StreamAccumulator } from "../dialect/stream-accumulator.js";
import type { DialectLatchState } from "./host-dialect-state.js";
import type { RunHandleState } from "./host-run-state.js";
import type { SubmitInputState } from "./host-submit-input-state.js";
import type { ToolSurfaceState } from "./host-tool-surface-state.js";
import type { OwnerCallbacks } from "./host-owner-callbacks.js";

/** What the config alone decides about an instance (`createOrchestratorFields`). */
export interface OrchestratorConfigFields {
  id: string;
  eventEmitter: AgentEventEmitter;
  gateway: AgentOrchestratorConfig["gateway"];
  gatewayForRole: AgentOrchestratorConfig["gatewayForRole"];
  systemPrompt: string;
  maxTurns: number;
  middlewares: NonNullable<AgentOrchestratorConfig["middlewares"]>;
  modelForRole: AgentOrchestratorConfig["modelForRole"];
  enableThinking: boolean;
  reasoningEffort: AgentOrchestratorConfig["reasoning_effort"];
  workspaceRoot: string;
  sessionId: string;
  responseMode: NonNullable<AgentOrchestratorConfig["responseMode"]>;
  finalQaGateMode: NonNullable<AgentOrchestratorConfig["finalQaGateMode"]>;
  preRunTree: AgentOrchestratorConfig["preRunTree"];
  embedTexts: AgentOrchestratorConfig["embedTexts"];
  traceRecorder: AgentOrchestratorConfig["traceRecorder"];
}

/** What `bootstrapOrchestrator` builds around an instance. */
export interface OrchestratorParts {
  turnState: TurnStateMachine;
  recoveryEngine: RecoveryEngine;
  policyEngine: HarnessPolicyEngine;
  history: HistoryManager;
  subAgentHandler: SubAgentHandler;
}

/** The instance as bootstrap reads it; the parts exist once the constructor assigned them. */
export interface OrchestratorBootstrapTarget
  extends Readonly<OrchestratorConfigFields>, Readonly<OrchestratorParts> {
  readonly owner: OwnerCallbacks;
  readonly dialect: DialectLatchState;
  readonly toolSurface: ToolSurfaceState;
  readonly acc: Pick<StreamAccumulator, "takeContinuation">;
  readonly untrustedContentLedger: UntrustedContentLedger;
  readonly registry: { register(tool: RegisteredTool): void };
  readonly submitInput: SubmitInputState;
  readonly run: RunHandleState;
}
