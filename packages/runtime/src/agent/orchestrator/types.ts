import type {
  OpenAICompatibleGateway,
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../provider/provider-types.js";
import type { ModelRole, PrepareServingModel } from "../../models/types.js";
import type { AgentEventEmitter } from "../events.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import type { ModelSelectionResult, ToolDescriptor } from "../sub-agent.js";
import type { MemoryContextInjector } from "../../memory/memory-context-injector.js";
import type { ImageAttachment, ImageBudgetPolicy } from "../../image/types.js";
import type { PermissionPolicyEngine, RiskTier } from "../../permissions/policy-engine.js";
import type { PermissionController } from "../permission/permission-middleware.js";
import type { PermissionAskHostContext } from "../permission/permission-ask-policy.js";
import type { ProjectHookRunner } from "../../hooks/project-hooks.js";
import type { ReplayTraceRecorder } from "../../replay/trace-recorder.js";
import type { UntrustedContentLedger } from "../provenance/untrusted-content-ledger.js";
import type { SessionShellGrants } from "../../permissions/session-shell-grants.js";

/** Status values for an orchestrator. */
export type OrchestratorStatus = "idle" | "thinking" | "running" | "error" | "closed";

/** Configuration for creating a new agent orchestrator. */
/** See {@link AgentOrchestratorConfig.preRunTree}; the checkpoint manager implements it. */
export interface PreRunTreeSource {
  materializeCurrentRunPreImages(targetRoot: string): { restored: number; skipped: string[] };
  /** One file's text before this submit's first change to it; null: none kept (design write-scope evidence). */
  currentRunPreImageText?(filePath: string): string | null;
}

export interface AgentOrchestratorConfig {
  id?: string;
  gateway: ProviderGateway | OpenAICompatibleGateway;
  /** Resolve a gateway per role when roles use different providers. */
  gatewayForRole?: (role: ModelRole) => ProviderGateway | OpenAICompatibleGateway;
  systemPrompt: string;
  tools: Array<{
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
    execute: (args: string) => Promise<string>;
    /** Bridged MCP tool declared read-only by its server. */
    readOnly?: boolean;
  }>;
  subAgentTools?: ToolDescriptor[];
  /** The chat's model catalog and serving hands: a spawn may run on another model (`sub-agent-model-pick.ts`). */
  subAgentModels?: import("../sub-agent/sub-agent-model-pick.js").SubAgentModelServing;
  middlewares?: ToolMiddleware[];
  maxTurns?: number;
  modelForRole: (role: ModelRole) => Promise<ModelSelectionResult>;
  eventEmitter?: AgentEventEmitter;
  memoryInjector?: MemoryContextInjector;
  imagePolicy?: ImageBudgetPolicy;
  permissionPolicy?: PermissionPolicyEngine;
  permissionController?: PermissionController;
  /**
   * Live sandbox / allowlist / auto-approve facts for permission preflight.
   * When omitted, RiskTier "ask" still reaches the dialog (tests / headless
   * without a sandbox).
   */
  getPermissionAskContext?: () => PermissionAskHostContext;
  /**
   * "Always allow this folder" came back from the permission dialog. The host
   * persists the prefix and seeds `permissionPolicy` with an `allow` rule; the
   * orchestrator itself keeps no state for it.
   */
  onRememberPermissionPath?: (pathPrefix: string, access: "read" | "write") => void;
  /** The dialog's "always" for an offered settings rule (e.g. a browser host); the host persists it. */
  onRememberPermissionRule?: (rule: string) => void;
  /** Ask before writes: off | risky | all (see AppSettings.writeReviewMode). */
  writeReviewMode?: "off" | "risky" | "all";
  /**
   * Live risk lookup for names that cannot sit in DEFAULT_TOOL_RISK_MAP
   * (bridged `mcp_*`). Same object identity across tool hot-reloads.
   */
  resolveToolRisk?: (
    toolName: string,
    context?: { isMcpToolReadOnly?: (toolName: string) => boolean }
  ) => RiskTier | undefined;
  /** Live session working folder — extra allowed write prefix. */
  getWorkingFolder?: () => string | null;
  /** Folders a read may open without a question: the grants and readable skill packages. */
  getReadRoots?: () => string[];
  /** Write-access grants a write may target without a question; read-only grants never appear here. */
  getWriteRoots?: () => string[];
  /** The chat's session grants (prefixes, sandbox widenings) shared with its shell executor. */
  sessionShellGrants?: SessionShellGrants;
  compactionThreshold?: number;
  /**
   * Dynamic user/runtime prompt budget. This is checked on every turn so GUI
   * settings changes apply to a reused session orchestrator without restart.
   */
  getMaxPromptTokens?: () => number | undefined;
  /**
   * The context window the serving stack ACTUALLY loaded, when it is known
   * (LM Studio load setting, llama-server `--ctx-size`, discovery probe). The
   * completion budget is sized against this, not against what the model
   * architecture supports — see `resolveCompletionBudget`.
   */
  getServedContextTokens?: (role?: ModelRole, modelId?: string) => number | undefined;
  /** Existing discovery plane preflight for this role/model/endpoint. */
  prepareServingModel?: PrepareServingModel;
  /**
   * `load_skill` of a `context: fork` skill → the `spawn_subagent` call that
   * runs it, else undefined (`agent/skill-fork.ts`).
   */
  forkSkillCall?: (call: ProviderToolCall, task: string) => ProviderToolCall | undefined;
  /**
   * `call_mcp_tool` → the inner `mcp_<server>_<tool>` call (same id) when it is
   * admissible, else undefined (`orchestrator/capability-call-admission.ts`).
   */
  resolveCapabilityCall?: import("./capability-call-admission.js").ResolveCapabilityCall;
  /** Active skill body text, captured when a sub-agent is spawned. */
  getSkillsContext?: () => string;
  /** The conversation's active skills; compaction re-seats only their bodies. */
  getActiveSkillIds?: () => ReadonlySet<string>;
  initialMessages?: ProviderMessage[];
  workspaceRoot?: string;
  /**
   * The conversation this orchestrator serves. Keys session-owned workspace
   * state (the read-before-write record) so concurrent chats in one checkout
   * never vouch for each other's reads. Empty for single-conversation hosts.
   */
  sessionId?: string;
  /** The session-owned ledger; an orchestrator without one starts its own. */
  untrustedContentLedger?: UntrustedContentLedger;
  /** Chat mode lets reasoning finish and recovers toward visible answers; code mode nudges toward tools/actions. */
  responseMode?: "chat" | "code";
  /** Disable thinking/reasoning mode for this agent (default: true for router/planner, false for coder). */
  enable_thinking?: boolean;
  /**
   * Provider-side reasoning effort hint. Only applied when thinking is enabled
   * and the model profile explicitly supports request-level effort controls.
   */
  reasoning_effort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
  /**
   * Wire value sent as `reasoning_effort` to DISABLE thinking on no-think turns
   * (e.g. "none"). Only set when a live provider capability probe confirmed the
   * model accepts it; complements the assistant-prefill workaround.
   */
  reasoningDisableEffort?: "none" | "minimal";
  /** Called after each tool batch so the orchestrator can check live todo state. */
  getTodos?: () => Array<{ status: string; content: string; obligationEpochId?: string }>;
  /** Active ask obligation epoch — see `todo-obligation-scope.ts`. */
  getActiveTodoObligationEpochId?: () => string | null;
  /** Project hooks runner for lifecycle events that need orchestrator context. */
  hookRunner?: ProjectHookRunner;
  /**
   * The person already answered this very call (a dry run's "run it for real"): the permission
   * middleware answers its default asks like an allowing PreToolUse hook, never a rule that asked.
   */
  isCallApproved?: (toolCallId: string) => boolean;
  /**
   * Checkpoint hooks a writing sub-agent's worktree is merged back through.
   * Unset: sub-agents write the shared workspace directly.
   */
  subAgentWorktreeMerge?: import("../sub-agent/sub-agent-worktree.js").SubAgentMergeTarget;
  /** Named sub-agent definitions of this conversation (read once at scope creation). */
  subAgentDefinitions?: readonly import("../sub-agent/agent-definitions.js").SubAgentDefinition[];
  /** Active skill workspace policy — blocks artifact paths and exempts deck rewrites. */
  getSkillWorkspacePolicy?: () => import("../../skills/skill-workspace-policy.js").SkillWorkspacePolicy;
  /** Settings override for local model reliability tier (`auto` = catalog). */
  getModelReliabilityTierOverride?: () =>
    import("../../models/model-runtime-profile.js").ModelReliabilityTierOverride | undefined;
  /**
   * Live serving-class facts (URL + registry id). Hosted identity / non-loopback
   * URL win over leftover localhost on the gateway.
   */
  getLiveProviderContext?: () => { providerUrl?: string; provider?: string };
  /**
   * User messages the user steered into the running agent (Codex-style queue
   * "Steer"). Drained at each turn boundary and appended as user turns; a
   * `hookContext` (UserPromptSubmit `additionalContext`) follows its message.
   */
  takeSteerMessages?: () =>
    Promise<ReadonlyArray<string | SteeredUserInput>> | ReadonlyArray<string | SteeredUserInput>;
  /**
   * Whether a steered message is waiting, without taking it. A final answer
   * with one waiting continues the run instead of completing it.
   */
  hasSteerMessages?: () => boolean;
  /** Session approval mode — `plan` adds a read-only planning notice to the tail. */
  getApprovalMode?: () => import("../../permissions/approval-mode.js").ApprovalMode | undefined;
  /** Talk mode is on: the reply is read aloud, so a `[TALK MODE]` notice asks for short, speakable answers. */
  getTalkMode?: () => boolean;
  /**
   * The project's Stop hook for the main agent's final answer. A block sends
   * the model back to work (`finalize-turn-stop-hook.ts`); the host shows any
   * non-blocking hook message itself.
   */
  runStopHook?: (answer: string) => Promise<{ blocked: boolean; reason?: string | undefined }>;
  /** Resolve image attachments by id (workspace_read vision injection). */
  resolveAttachments?: (ids: string[]) => Promise<ImageAttachment[]>;
  /** Local-only execution trace sidecar. It is never added to session persistence. */
  traceRecorder?: ReplayTraceRecorder;
  /** Optional sink for harness Reliability counters. */
  onRecoveryEvent?: (event: import("../orchestrator/recovery-engine.js").RecoveryEvent) => void;
  /** Optional sink for policy-plane decisions (demotions → GUI inline notice). */
  onPolicyDecision?: (decision: import("../policy/types.js").GuardDecision) => void;
  /**
   * Knowledge-index retrieval for deterministic pre-localization. When wired, a
   * localization-shaped code request gets its candidate symbols, and a chat
   * request its working folder's matching files, retrieved before the turn
   * instead of the model having to find them (see `code-localization.ts`).
   */
  searchProjectKnowledge?: import("../code-localization.js").KnowledgeSearchFn;
  /**
   * Contrastive user-intent overlay (act-class / chat groups). Same fn as tool rerank.
   */
  embedTexts?: import("../../embeddings/contrastive-match.js").ContrastiveEmbedFn;
  /**
   * Final verification tier at Done (auto-verify of the outstanding plan for
   * the `major` evidence tier; only fact checks hold Done). Default
   * `"proportional"`; `"off"` for prompt eval, transcript replay and unit tests
   * with mock gateways that never run real scans.
   */
  finalQaGateMode?: "proportional" | "off";
  /**
   * Rebuilds the tree as it stood before this submit (this submit's checkpoint
   * pre-images written into `targetRoot`). Done checks use it to tell failures
   * this run caused from ones the project already had.
   */
  preRunTree?: PreRunTreeSource;
  /**
   * Fired when history compaction commits a structural bridge (automatic or
   * `/compact`). Context Epoch plane should `requestEpochReplace()` here —
   * distinct from model-bridge compaction "epochs".
   */
  onHistoryCompacted?: () => void;
  /**
   * After every structural compaction, before the submit context is written
   * again: the cut removed the Context Epoch notices, so they are told again.
   */
  restateSessionContext?: (
    history: import("../context-epoch/controller.js").ContextUpdateSink
  ) => Promise<void>;
  /** Submit snapshot consumers must use instead of re-classifying user text. */
  onTaskHarnessContext?: (
    context: import("../task-harness/task-harness-types.js").TaskHarnessContext
  ) => void;
}

/** One steered queue item as the running agent receives it. */
export interface SteeredUserInput {
  text: string;
  /** UserPromptSubmit hook `additionalContext` for this message. */
  hookContext?: string;
  /** Sent by another conversation (`agent/session/session-messages.ts`), not by the user. */
  fromSession?: boolean;
}
