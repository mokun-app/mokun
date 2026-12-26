/**
 * Shared types and small pure helpers for the tool-call-post-effects
 * cluster modules. Each cluster receives a `PostEffectContext` (the public
 * options bundle plus the derived `isCodeMode` flag) so extracted modules
 * don't need to re-thread every field individually.
 */

import type { ReplayTraceRecorder } from "../../trace/trace-recorder.js";
import type { ModelRole } from "../../../models/types.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { type ModelRuntimeProfile } from "../../../models/model-runtime-profile.js";
import type { ToolResultProvenance } from "../../provenance/types.js";
import { extractShellResultExitCode } from "../../../skills/skill-build-recovery.js";
import type { UnrunReason } from "../../turn/tool-call/tool-result-report.js";
import type { HistoryManager } from "../history/history-manager.js";
import type { LoopGuard } from "../loop-guards.js";
import type { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import type { HarnessMessageChannel } from "../harness-message-channel.js";
import { FILE_WRITE_TOOLS } from "../../../tools/tool-effects.js";
import type { PreRunTreeSource } from "../types.js";
import type { RecoveryCeiling, RecoveryEvent } from "../recovery/recovery-engine.js";

export interface ExecutedToolResult {
  id: string;
  name: string;
  content: string;
  provenance: ToolResultProvenance;
  /** The harness wrote this result instead of the tool (see `ExecutedToolResult.harnessRefusal` in tool-executor). */
  harnessRefusal?: true;
  /** The executor answered without running the call (see `ExecutedToolResult.unrun` in tool-executor). */
  unrun?: UnrunReason;
  /** The result is a program's own report (see `ExecutedToolResult.programResult` in tool-executor). */
  programResult?: true;
  /** With `programResult`: the program exited with a failure verdict. */
  programFailed?: true;
  /** The workspace files the call really opened (see `ExecutedToolResult.openedFiles` in tool-executor). */
  openedFiles?: string[];
  /** Machine-readable evidence carried outside model/display content. */
  structuredEvidence?: { failingTests?: string[] };
}

export interface CompactedToolResult extends ExecutedToolResult {
  compactedContent: string;
}

/**
 * What the post-effect cluster asks the phase layer to do next.
 *
 * - `none` / `continue_loop`: the batch ran; the phase continues as progress.
 * - `retry`: a non-progress continuation that already spent a finite budget
 *   (refused batch, dead MCP, router-diagnosed failure streak) — the phase
 *   brands it through `retryAfterRecovery`.
 * - `stop`: a harness soft-stop. The phase ends the run as a `blocked`
 *   `completeTurn`; the text comes from `display-catalog/harness-stop.ts`. Nothing in
 *   this cluster may throw to end a run (the run-loop would classify it as a
 *   failure and drop the draft).
 */
export type PostToolTurnAction =
  | "none"
  | "continue_loop"
  | { kind: "retry"; event: RecoveryEvent }
  | {
      kind: "stop";
      reason: "post_tool_hook" | "tool_failures_exhausted" | "refused_batches_exhausted";
      stopText: string;
    };

/**
 * Batches the harness refused wholesale (pre-guards or at execution) before the
 * run pauses. Generous on purpose: individual guards own their own budgets;
 * this only bounds a model that keeps choosing forbidden calls.
 */
export const REFUSED_BATCH_LIMIT = 16; // @provenance cap

/** Shared submit budget key for wholesale-refused batches (pre-guard + execution). */
export const REFUSED_BATCH_BUDGET_KEY = "pre_guard_rejected_batch";

/** Dead-MCP notices before an all-infra-failed batch counts as an ordinary failure. */
export const MCP_DOWN_NOTICE_LIMIT = 2;

/**
 * Submit-wide ceiling on ordinary all-failed batches (limit: `failing_batches`
 * in harness-strictness). The consecutive streak is adjacency-based —
 * [fail, fail, success] resets it to zero forever — so this budget counts every
 * failing batch across the submit on its own key, bounding the class without
 * burning loop_global's three router attempts. A batch that lands a successful
 * workspace change refunds it (`batchMadeWorkspaceProgress`): a red/fix/red
 * loop that keeps editing is working, not stuck. The refund is bounded by
 * `FAILING_BATCHES_ABSOLUTE_KEY` (`failing_batches_total`).
 */
export const FAILING_BATCHES_TOTAL_KEY = "loop_global:failures_total";
/** Charged by the same attempt, never refunded: bounds a fail/progress/fail loop. */
export const FAILING_BATCHES_ABSOLUTE_KEY = "loop_global:failures_absolute";

export interface PostToolEffectsSink {
  addSystemMessage(content: string, channel: HarnessMessageChannel): void;
  addStructuredControl(
    key: string,
    state: import("../phases/run-control-types.js").RunControlState,
    options?: import("../run-controls.js").RunControlOptions
  ): void;
  /** Retire a recovery run-control once its condition has cleared. */
  retireRunControl?(key: string): void;
}

export interface ApplyRegularToolPostEffectsOptions {
  regularCalls: ProviderToolCall[];
  results: ExecutedToolResult[];
  compactedResults: CompactedToolResult[];
  role: ModelRole;
  loopCtx: LoopTurnContext;
  preferredEditFormat: ModelRuntimeProfile["preferredEditFormat"];
  workspaceRoot: string;
  history: HistoryManager;
  loopGuard: LoopGuard;
  /**
   * Spend a finite submit budget through the recovery facade. Defaults to the
   * shared `loop_global` budget; refused batches and dead-MCP notices pass their
   * own key/limit.
   */
  requestLoopRecovery: (input: {
    subject: string;
    cause: string;
    remedy: string;
    budgetKey?: string;
    causeCode?: string;
    limit?: number;
    /** An absolute budget on top of `limit` that no refund resets. */
    ceiling?: RecoveryCeiling;
    /** A counter, not an incident: no recovery event unless the budget denies. */
    countOnly?: true;
  }) => RecoveryEvent;
  getTodos?: () => Array<{ status: string; content: string }>;
  hookRunner?: {
    run: (
      hook: "PostToolBatch",
      payload: {
        cwd: string;
        results: Array<{ tool_call_id: string; tool_name: string; content: string }>;
      }
    ) => Promise<{ blocked?: boolean; reason?: string; additionalContext?: string }>;
  };
  registryToolNames?: string[];
  resolveModelProfile: (role: ModelRole) => Promise<ModelRuntimeProfile>;
  runLoopRecovery: (
    stuckOn: string,
    loopDescription: string | undefined,
    role: ModelRole
  ) => Promise<string>;
  sink: PostToolEffectsSink;
  /** Cancels in-process verification and router diagnosis on user abort. */
  abortSignal?: AbortSignal;
  /** Submit identity used to scope attachment evidence records. */
  traceSubmitId?: string;
  /** Trace sink for in-process checks (`verification_check`). */
  traceRecorder?: ReplayTraceRecorder;
  /** Pre-run tree for attributing mid-run check failures to the project, not the run. */
  preRunTree?: PreRunTreeSource;
  /** Orchestrator / sub-agent id stamped onto evidence records. */
  agentId?: string;
  parentId?: string;
}

/** Shared bundle threaded through every post-tool-effect cluster function. */
export interface PostEffectContext extends ApplyRegularToolPostEffectsOptions {
  isCodeMode: boolean;
}

/** File writes that update evidence / project-map (EffectSpec registry). */
export const WRITE_TOOLS = FILE_WRITE_TOOLS;

// Keep canonical shell_task on the same post-effect surface as its legacy
// task handlers. It does not create new shell effects itself, but a frontdoor
// call must remain visible to the shared shell bookkeeping.
export const SHELL_TOOLS = new Set([
  "shell_exec",
  "shell_start",
  "shell_task",
  "shell_wait",
  "shell_read"
]);

/**
 * True only for an observed exit code 0: the program ran to its own end with
 * a success verdict, or a task view reports `exit_code: 0`. A background
 * start or a still-running task has no exit code yet and counts as neither.
 */
export function shellResultExitedZero(
  result: Pick<ExecutedToolResult, "content" | "programResult" | "programFailed">
): boolean {
  if (result.programResult) return result.programFailed !== true;
  return extractShellResultExitCode(result.content) === 0;
}

export function isAnchorRecoveryGuardFailure(raw: string): boolean {
  return /Safety Guard:\s*File/i.test(raw) && /workspace_read/i.test(raw);
}
