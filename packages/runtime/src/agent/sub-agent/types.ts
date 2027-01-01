import type {
  OpenAICompatibleGateway,
  ProviderMessage
} from "../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../models/provider-types.js";
import type { ModelRole, PrepareServingModel } from "../../models/types.js";

export type { SubAgentType };

/** Runtime result of model selection for a sub-agent role. */
export interface ModelSelectionResult {
  role: ModelRole;
  modelId: string;
  source: "session" | "role" | "default";
}

/** Internal tool descriptor with executable function. */
export interface ToolDescriptor {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
  execute: (args: string) => Promise<string>;
  /** MCP tools only: declared read-only (`readOnlyHint` / host declaration). */
  readOnly?: boolean;
  /** MCP tools only: user-pinned or session-loaded — never dropped by the goal rerank. */
  pinned?: boolean;
}

import type { ServingClass, WorkspaceOccupancy } from "../task-harness/task-harness-types.js";
import type { HarnessEnforcementTier } from "../policy/harness-strictness.js";
import type { SkillWorkspacePolicy } from "../../skills/skill-workspace-policy.js";
import type { SlicePlanState } from "../workplan/slice-orchestrator.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import type { UntrustedContentLedger } from "../provenance/untrusted-content-ledger.js";
import type { SubAgentType } from "../../contracts/task-shape.js";
import type { SubAgentProgress } from "../../contracts/sub-agent-progress.js";
import type { RecoveryEvent } from "../turn/run/recovery-event.js";
import type { RECOVERY_BUDGETS } from "../turn/run/recovery-budgets.js";

/** Parent harness snapshot — sub-agents inherit classification; no re-sniff. */
export interface SubAgentParentHarness {
  servingClass: ServingClass;
  greenfieldMode: boolean;
  stackBootstrapped: boolean;
  scaffoldEstablished: boolean;
  bootstrapRecovery: HarnessEnforcementTier;
  occupancy?: WorkspaceOccupancy;
  /** Parent submit text — bootstrap recovery copy only, not re-classification. */
  userMessage?: string;
}

export interface SubAgentParentBrief {
  harness: SubAgentParentHarness;
  /** The parent session's thinking: the sub-agent thinks as the user set it (default: on). */
  thinking?: import("../side-call/warm-side-call.js").SessionThinking;
  repoContextExcerpt?: string;
  workplanExcerpt?: string;
  slicePlanState?: SlicePlanState | null;
  skillWorkspacePolicy?: SkillWorkspacePolicy;
  /** Folders the parent's read tools open without a question. */
  readRoots?: string[];
  /** Parent provenance state shared with inherited shell/write tools. */
  provenance?: {
    trustedMessages: ProviderMessage[];
    ledger: UntrustedContentLedger;
    /** The OS sandbox is closed for un-escalated shell commands (`isOsShellSandboxClosed`). */
    shellSandboxClosed?: boolean;
    /** The OS sandbox is active with its network closed, whatever folders the parent opened. */
    shellNetworkClosed?: boolean;
    /** Hosts the user opened for the parent's shell: hosts the user gave. */
    shellGrantedHosts?: readonly string[];
    /** The parent's sink guard, asked once a result is on the ledger: the note for a file it put back. */
    settleSinks?: () => Promise<string | undefined>;
  };
  /**
   * The parent has a permission dialog (`OrchestratorHost.hasPermissionChannel`): the
   * sub-agent's calls reach it through the shared middleware, so the guards leave
   * every `ask`-tier question to it.
   */
  hasPermissionChannel?: true;
  /**
   * The parent could not supply its guard facts (the brief builder threw). The
   * scope-class deny guards cannot be evaluated without them, so they fail
   * closed: every file-writing call is refused (`applySubAgentPerCallGuard`).
   */
  guardFactsUnavailable?: true;
}

/** A `ctx_files` entry embedded in the brief (whole, or as a head). */
export interface SubAgentContextFile {
  path: string;
  content: string;
  mtimeMs?: number;
  size?: number;
  embeddedAtMs?: number;
  /** Set when only the first `embeddedLines` of `totalLines` are embedded. */
  embeddedLines?: number;
  totalLines?: number;
}

/** A `ctx_files` entry the agent must open itself, and why. */
export interface SubAgentListedContextFile {
  path: string;
  reason: "binary" | "budget" | "unreadable";
  detail?: string;
}

/** Configuration for creating a new sub-agent. */
export interface SubAgentConfig {
  parentId: string;
  goal: string;
  contextFiles: SubAgentContextFile[];
  /** `ctx_files` not embedded — the brief lists them with the reason. */
  listedContextFiles?: SubAgentListedContextFile[];
  agentType: SubAgentType;
  parentTools: ToolDescriptor[];
  /** The parent's execution middleware, including permission gating. */
  toolMiddlewares?: ToolMiddleware[];
  /**
   * A named agent definition: its instructions lead the task message and its
   * `tools` list replaces the goal rerank (`agent-definitions.ts`);
   * `disallowedTools` is withheld from either.
   */
  definition?: { name: string; prompt: string; tools?: string[]; disallowedTools?: string[] };
  /**
   * The parent's capability-call admission: `call_mcp_tool` runs as its inner
   * MCP tool, before the hook and every guard (`capability-call-admission.ts`).
   */
  resolveCapabilityCall?: import("../turn/tool-call/capability-call-types.js").ResolveCapabilityCall;
  /** The parent's PreToolUse hook stage (runs before the sub-agent's guards). */
  preToolUseHook?: (
    toolCall: import("../../provider/openai-compatible-gateway.js").ProviderToolCall,
    signal?: AbortSignal
  ) => Promise<import("../hooks/project-hooks.js").PreToolUseStageResult>;
  /** Releases the held hook verdict once the call has ended, executed or stopped. */
  releasePreToolUse?: (toolCallId: string) => void;
  gateway: ProviderGateway | OpenAICompatibleGateway;
  modelForRole: (role: ModelRole) => Promise<ModelSelectionResult>;
  /** Prime endpoint-scoped serving metadata before resolving the role profile. */
  prepareServingModel?: PrepareServingModel;
  cwd?: string;
  /** Test seam — production always runs SUB_AGENT_DEFAULT_MAX_TURNS. */
  maxTurns?: number;
  /** Dynamic prompt budget passed from the parent UI/model settings. */
  maxPromptTokens?: number;
  /** The window the server loaded for a model; the completion budget is sized against it. */
  getServedContextTokens?: (role: ModelRole, modelId: string) => number | undefined;
  name?: string;
  skillsContext?: string;
  parentHistorySummary?: string | undefined;
  /** Inherited parent harness + support-plane excerpts. */
  parentBrief?: SubAgentParentBrief;
  /**
   * Paths the parent agent already modified this session. Sub-agent writes to
   * these paths are blocked (recoverable) with a re-read remedy,
   * except paths booked from earlier spawns (`SUB_AGENT_WRITE_OWNER`).
   */
  parentFilesModifiedThisSession?: ReadonlyMap<string, string> | readonly string[];
  /** Parent write records captured at spawn time, for distinguishing later writes. */
  parentFilesModifiedAtSpawn?: ReadonlyMap<string, string>;
  /** Live per-path generations plus the spawn snapshot catch same-tool repeated writes. */
  parentFileWriteGenerations?: ReadonlyMap<string, number>;
  parentFileWriteGenerationsAtSpawn?: ReadonlyMap<string, number>;
  /** When provided, aborting this signal cancels the sub-agent's HTTP requests immediately. */
  abortSignal?: AbortSignal;
  /**
   * Raw tool results of every sub-agent turn, reported to the parent.
   *
   * Exists so verification a sub-agent RAN can be booked as evidence. Without
   * it the accounting was inverted: sub-agent *writes* armed the done gates
   * (`filesModifiedThisSession`), but a green `workspace_verify_project` inside
   * a sub-agent produced no `EvidenceRecord` at all, so for every gate that
   * verification had simply not happened. Both directions worked against the
   * run.
   */
  onToolResults?: (
    results: ReadonlyArray<{ name: string; content: string }>,
    agentId: string
  ) => void;
  /** Set from the run observer: a recovery the parent records, such as a refused output. */
  recordRecovery?: (event: RecoveryEvent) => void;
  /** Set from the run observer: parent-side tracing of guard blocks. */
  recordGuardBlock?: (row: SubAgentGuardBlockRow) => void;
}

/** Runtime state of a sub-agent. A `completed` agent can be resumed by a message. */
export interface SubAgentState {
  id: string;
  name: string;
  type: SubAgentType;
  goal: string;
  status: "pending" | "running" | "completed" | "error";
}

/** The budgets whose end stops a sub-agent run short. */
export type SubAgentAbortBudget = Extract<
  keyof typeof RECOVERY_BUDGETS,
  | "subAgentMalformedCall"
  | "subAgentReasoningOnly"
  | "subAgentEmptyResponse"
  | "subAgentFailedTurns"
  | "truncatedWrite"
  | "refusedBatch"
>;

/** Why a run ended short of its own final answer. */
export type SubAgentStop = SubAgentAbortBudget | "turnLimit" | "cancelled" | "error";

export interface SubAgentStoppedPass {
  output: string;
  marker?: string;
}

/** What one run of a sub-agent session (spawn or resume) produced. */
export interface SubAgentRunResult {
  /** The run's accumulated assistant text plus harness markers (abort, turn limit). */
  output: string;
  /** The closing message of a naturally completed run — the report. */
  finalMessage: string;
  completedNaturally: boolean;
  /**
   * Set when the run, or an earlier pass of it, stopped short: what the parent
   * classifies from. The markers in `output` are for the model to read.
   */
  stoppedBy?: SubAgentStop;
  /** The marker line this pass appended to `output` when it stopped short. */
  stopMarker?: string;
  /** Passes of the drive that stopped short and that a later pass answered after. */
  stoppedPasses?: readonly SubAgentStoppedPass[];
  /** Workspace paths this run wrote (observed writes, not claims). */
  filesWritten: string[];
}

export type SubAgentEventHandler = (progress: SubAgentProgress) => void;

/** One trace row of a sub-agent run (`ReplaySubAgentEventV1` without metadata). */
export interface SubAgentTraceRow {
  agentId: string;
  name: string;
  agentType: SubAgentType;
  phase: "started" | "turn" | "finished";
  /** The model and provider a run serves on when it is not the chat's own (set on "started"). */
  model?: string;
  provider?: string;
  resumed?: boolean;
  background?: boolean;
  turn?: number;
  toolNames?: string[];
  usage?: import("../turn/provider-limits/usage-ledger.js").ProviderUsageReport;
  outcome?: "completed" | "partial" | "failed";
}

/**
 * Parent-side accounting for sub-agent runs, bound per spawn batch and
 * captured per run — a background run keeps booking into the submit that
 * started it. Accounting is never asymmetric (Harness-Intentional-Exceptions).
 */
export interface SubAgentRunObserver {
  /** Raw tool results of each turn — verification evidence. */
  onToolResults?: (
    results: ReadonlyArray<{ name: string; content: string }>,
    agentId: string
  ) => void;
  /** Host-reported usage of one sub-agent turn — usage ledger and submit meter. */
  onUsage?: (
    usage: import("../turn/provider-limits/usage-ledger.js").ProviderUsageReport,
    agentId: string
  ) => void;
  /** Trace rows: run start, every model turn, run finish. */
  trace?: (row: SubAgentTraceRow) => void;
  /** A recovery attempt inside the run — traced as the main loop traces its own. */
  recordRecovery?: (event: RecoveryEvent) => void;
  /** A per-call guard blocked inside the run — traced as a guard-layer row. */
  recordGuardBlock?: (row: SubAgentGuardBlockRow) => void;
}

/** One sub-agent guard block, mirrored into the parent's policy trace. */
export interface SubAgentGuardBlockRow {
  callId: string;
  toolName: string;
  agentId: string;
  reason: string;
  /** The guard that refused; absent only when the refusal has no registered guard. */
  guardId?: string | undefined;
}

export type { SubAgentProgress };
