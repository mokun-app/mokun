import type { ModelRole } from "../../models/types.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { ModelRuntimeProfile } from "../../models/model-runtime-profile.js";
import type { LoopTurnContext } from "./loop-turn-context.js";
import type { SkillWorkspacePolicy } from "../../skills/skill-workspace-policy.js";
import type { HarnessPolicyEngine } from "../policy/policy-engine.js";
import type { HistoryManager } from "./history-manager.js";
import type { UntrustedContentLedger } from "../provenance/untrusted-content-ledger.js";
import type { EmbeddingProvider } from "../../embeddings/embedding-provider.js";
import type { ReplayTraceRecorder } from "../../replay/trace-recorder.js";
import type { RecoveryEvent } from "./recovery-engine.js";
import type { PolicyRefusal } from "../steering-render.js";
import {
  type GuardMeta,
  type GuardPolicyAction,
  type PolicyGuardSink
} from "../policy/pre-guard-policy.js";

export interface ToolGuardSink extends PolicyGuardSink {
  addStructuredControl(
    key: string,
    state: import("./phases/types.js").RunControlState,
    options?: import("./run-controls.js").RunControlOptions
  ): void;
  recordTurnFailed(): void;
}

export interface FilterRegularToolCallsOptions {
  regularCalls: ProviderToolCall[];
  /**
   * User PreToolUse hooks — run as the first step so a hook's `updatedInput`
   * is validated by every later guard. Absent in chat mode.
   */
  preToolUseHook?: (
    toolCall: ProviderToolCall
  ) => Promise<import("../../hooks/project-hooks.js").PreToolUseStageResult>;
  /** Releases the hook runner's held verdict of a call the guards stopped before execution. */
  releasePreToolUse?: (toolCallId: string) => void;
  spawnCallCount: number;
  role: ModelRole;
  loopCtx: LoopTurnContext;
  preferredEditFormat: ModelRuntimeProfile["preferredEditFormat"];
  workspaceRoot: string;
  registryToolNames?: string[];
  skillWorkspacePolicy?: SkillWorkspacePolicy;
  policyEngine?: HarnessPolicyEngine;
  history?: HistoryManager;
  untrustedContentLedger?: UntrustedContentLedger;
  /**
   * Provider for the semantic provenance check. Absent → the guard uses the
   * shared local model (`provenance-embedding-provider.ts`); tests inject a fake
   * or leave it off entirely (shingle-only).
   */
  embeddingProvider?: EmbeddingProvider;
  traceRecorder?: ReplayTraceRecorder;
  traceSubmitId?: string;
  recordProvenanceNearMiss?: (input: {
    toolName: string;
    score: number;
    sourceProvenanceClass: import("../provenance/types.js").ProvenanceClass;
  }) => void;
  /**
   * A permission controller is wired, so an `ask` verdict can really be asked.
   * When false the pre-guard has to refuse those itself — see the path-boundary
   * step in `tool-call-per-call-guards.ts`.
   */
  hasPermissionChannel?: boolean;
  /**
   * The OS sandbox is closed for un-escalated shell commands
   * (`isOsShellSandboxClosed`): a provenance hit on one is held, not refused.
   */
  shellSandboxClosed?: boolean;
  /** The OS sandbox is active with its network closed (`isOsShellSandboxClosed`): a yes may cover later contained commands. */
  shellNetworkClosed?: boolean;
  /** Hosts the user opened for this chat's shell (its widening): they count as hosts the user gave. */
  shellGrantedHosts?: readonly string[];
  /** Extra folders the user granted write access to (session working folder). */
  allowedPathPrefixes?: string[];
  /** Every folder a read may open without a question (grants, readable skill packages). */
  getReadRoots?: () => string[];
  /**
   * The host's recovery facade (`recordRecovery`). Steer voices that could
   * otherwise repeat every turn spend a finite budget through it (explore
   * exhaustion). Absent only in unit fixtures that drive a single step.
   */
  recordRecovery?: (
    input: Omit<RecoveryEvent, "attempt" | "allowed" | "limit" | "scopeId">,
    limit: number,
    ceiling?: import("./recovery-engine.js").RecoveryCeiling
  ) => RecoveryEvent;
  sink: ToolGuardSink;
}

/**
 * Shared state threaded through the ordered guard sequence. Detection lives in
 * each step (or the per-domain policy module it imports); verdict tiers, the
 * progress breaker, and dedupe live in the policy engine behind `guard`.
 *
 * Four things are owned by the sequence spine (`runPreGuardSequence`), never by
 * a step, so the next guard inherits them instead of having to remember them:
 * - a call `guard` blocked is dropped from `regularCalls` after every step;
 * - a batch the steps emptied fails the turn exactly once and stops the sequence;
 * - counters charged by a step are settled against the calls that survive;
 * - steering side effects (RecoveryMode arming, run controls, advisories) of a
 *   step that does not block are committed against the survivors — a batch a
 *   later guard rejected leaves none behind.
 */
export interface GuardExecutionState {
  readonly options: FilterRegularToolCallsOptions;
  regularCalls: ProviderToolCall[];
  /**
   * Route one detection through the policy engine; **true = call is blocked**.
   *
   * `true` means the engine already answered the call with a `tool` message; the
   * spine removes that call after the step, so it can never execute as well.
   * `false` means a non-blocking verdict with NO `tool` message — a step must
   * not drop the call itself then, or the assistant turn is orphaned.
   */
  guard: (toolCall: ProviderToolCall, refusal: PolicyRefusal, meta: GuardMeta) => boolean;
  /** Action returned by the policy engine for the most recent guard call. */
  lastGuardAction: GuardPolicyAction;
  /**
   * Side-effect-free verdict for a batch-level steer that intercepts no single
   * call (RecoveryMode arming). `allow` means the policy does not act — arm
   * nothing (hosted `off`, policy `off`, no engine).
   */
  previewAction(guardId: string): GuardPolicyAction;
  /**
   * Register a settlement run once the sequence ends, with the calls that will
   * actually execute (`[]` when the batch was rejected). A step that charged a
   * counter for its view of the batch uses it to undo charges for calls a later
   * step dropped — so budgets reflect only survivors.
   */
  onSettle(settle: (survivors: readonly ProviderToolCall[]) => void): void;
  /**
   * Register a steering side effect (RecoveryMode arming, run control,
   * advisory). The spine runs it after every settlement, in step order, with
   * the calls that will execute — and never when the batch was rejected. A
   * fail-open (steer-only) guard decides its voice here, against counters that
   * already reflect only survivors; a call a later step dropped never ran, so it
   * cannot have earned a contract. Blocking guards keep emitting inline: their
   * control is the reason the batch was rejected.
   */
  commit(effect: (survivors: readonly ProviderToolCall[]) => void): void;
}

export type PreGuardStep = (state: GuardExecutionState) => void | Promise<void>;

/** True when the policy acted on the call (steer, nudge, block …) — arm only then. */
export function guardActs(
  state: GuardExecutionState,
  toolCall: ProviderToolCall,
  refusal: PolicyRefusal,
  meta: GuardMeta
): boolean {
  state.guard(toolCall, refusal, meta);
  return state.lastGuardAction !== "allow";
}
