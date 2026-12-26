/**
 * Prompt-budget compaction plane.
 *
 * One mechanism for "history is too large for the live window":
 * - keep-recent resolution under token pressure (turn-count must not veto)
 * - **post-compaction keep budget** — turn count alone leaves keep windows
 *   at ~78k tokens (fat tool reads); shrink turns + slim oversized tool bodies
 *   in the keep slice so each bridge lands with real headroom
 * - mid-epoch structural rewrite when history has grown enough since the last
 *   bridge (long agent runs — without re-slicing every pressure turn)
 * - context-overflow / history-pressure detection from provider bodies
 *   (token window, provider truncation notices, middle-out responses)
 * - unified recoverable context-pressure check used by stream-turn retry
 *   (including timeout + outbound message-count pressure on hosted models)
 * - context-bridge polish mode: append-turn only; never a cold isolated family
 *
 * Settings/profile budgets and llama.cpp n_ctx can diverge; this plane
 * closes that class of failure instead of special-casing one error string.
 */

import { BRIDGE_APPEND_TURN_OVERHEAD_TOKENS } from "./history-manager-types.js";
import { findRecentSemanticStart } from "./history-aging-policy.js";
import { DEFAULT_MAX_CONTEXT_TOKENS } from "../../../models/context-window-discovery.js";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import {
  DEFAULT_TAIL_TOOL_RESULT_SLIM,
  type TailToolResultSlimConfig
} from "../tool-call/tool-result-slim.js";

// The rejection classes and the learned-limit store live in their own modules;
// this plane stays the import site its many callers use.
export {
  isRecoverableContentInspectionRejection,
  isRecoverableContextOverflowRejection,
  isRecoverableProviderContextPressure,
  looksLikeContentInspectionNotice,
  looksLikeContextOverflowNotice,
  parseProviderContextBreakdown,
  parseProviderContextLimitTokens,
  PROVIDER_CONTENT_INSPECTION_RETRY_LIMIT,
  type ProviderContextBreakdown
} from "../provider-limits/provider-context-rejection.js";
export {
  applyLearnedContextLimitToBudget,
  getLearnedProviderContextLimit,
  noteSuccessfulPromptTokens,
  recordProviderContextLimit,
  resetLearnedProviderContextLimit
} from "../provider-limits/learned-context-limit.js";

export const DEFAULT_COMPACTION_KEEP_RECENT_TURNS = 24;
export const MIN_COMPACTION_KEEP_RECENT_TURNS = 4;
/** Turns beyond `keep` required so the compact region is non-empty. */
export const COMPACTION_BRIDGE_SLACK_TURNS = 2;
/** Aggressive keep window when a preflight / overflow retry must free space fast. */
export const PROMPT_BUDGET_AGGRESSIVE_KEEP_RECENT_TURNS = 6;

/** Share of the prompt budget at which history compacts when no threshold is configured. */
export const DEFAULT_COMPACTION_BUDGET_SHARE = 0.9;
/** Floor so a tiny configured budget still leaves room for a working turn. */
export const MIN_DEFAULT_COMPACTION_THRESHOLD_TOKENS = 8_192; // @provenance design

/**
 * Compaction threshold for a prompt budget, or for the core default window
 * while the live window is still unknown.
 */
export function resolveDefaultCompactionThreshold(promptBudgetTokens: number | undefined): number {
  const budget =
    promptBudgetTokens !== undefined &&
    Number.isFinite(promptBudgetTokens) &&
    promptBudgetTokens > 0
      ? promptBudgetTokens
      : DEFAULT_MAX_CONTEXT_TOKENS;
  return Math.max(
    MIN_DEFAULT_COMPACTION_THRESHOLD_TOKENS,
    Math.floor(budget * DEFAULT_COMPACTION_BUDGET_SHARE)
  );
}

/**
 * Under token pressure, shrink `keepRecentTurns` so short / tool-heavy
 * threads can still form a context bridge. Without pressure, preserve the
 * requested window (and refuse when there aren't enough turns to bridge).
 */
export function resolveCompactionKeepRecentTurns(options: {
  semanticTurnCount: number;
  requestedKeepRecentTurns?: number;
  tokenPressure: boolean;
}): { keepRecentTurns: number; canBridge: boolean } {
  const requested = Math.max(
    MIN_COMPACTION_KEEP_RECENT_TURNS,
    Math.floor(options.requestedKeepRecentTurns ?? DEFAULT_COMPACTION_KEEP_RECENT_TURNS)
  );
  if (!options.tokenPressure) {
    return {
      keepRecentTurns: requested,
      canBridge: options.semanticTurnCount > requested + COMPACTION_BRIDGE_SLACK_TURNS
    };
  }

  // canBridge requires: semanticTurnCount > keep + slack
  // ⇒ keep <= semanticTurnCount - slack - 1
  const maxKeepForBridge = options.semanticTurnCount - COMPACTION_BRIDGE_SLACK_TURNS - 1;
  if (maxKeepForBridge < MIN_COMPACTION_KEEP_RECENT_TURNS) {
    return { keepRecentTurns: requested, canBridge: false };
  }
  return {
    keepRecentTurns: Math.min(requested, maxKeepForBridge),
    canBridge: true
  };
}

/**
 * Keep-window for a bridge that runs INSTEAD of raw retention, or `null` when
 * even that is impossible (nothing would be left to summarize).
 *
 * Why this exists: under sustained budget pressure the two mechanisms measure
 * different things. `retainRecentMessagesForPayload` keeps the last N **raw**
 * messages; `resolveCompactionKeepRecentTurns` gates the bridge on **semantic**
 * turns. Mokun's history is mostly neither — harness system notices and tool
 * results — so a retention window of 12 raw messages typically contains only
 * 3–5 semantic turns, below the bridge's `MIN + slack + 1` floor. The bridge
 * then never runs again, and retention re-fires every turn.
 *
 * The fallback is strictly worse than the thing it replaces: retention throws
 * the dropped region away behind a marker, the bridge turns it into a summary.
 * So when retention is about to run, bridge over the SAME window instead —
 * keeping however many semantic turns that window actually holds. No new
 * threshold is introduced; the number is derived from the retention window the
 * caller already chose.
 */
export function resolvePressureBridgeKeep(options: {
  roles: readonly string[];
  retentionWindowMessages: number;
}): number | null {
  const total = options.roles.length;
  const isSemantic = (role: string): boolean => role === "user" || role === "assistant";
  const windowStart = Math.max(0, total - Math.max(0, Math.floor(options.retentionWindowMessages)));
  let semanticInWindow = 0;
  for (let i = windowStart; i < total; i++) {
    if (isSemantic(options.roles[i]!)) semanticInWindow++;
  }
  const semanticTotal = options.roles.reduce((sum, role) => sum + (isSemantic(role) ? 1 : 0), 0);
  // At least one turn to keep, and at least one turn left over to summarize.
  const keep = Math.min(semanticInWindow, semanticTotal - 1);
  return keep >= 1 ? keep : null;
}

/**
 * Prefer the larger of the local estimate and the last provider-reported
 * `usage.prompt_tokens`. Local tokenizers (and gpt-tokenizer) routinely
 * under-count vs llama.cpp; Safety Buffer compaction must not sleep while
 * the live KV already ate the reserved headroom.
 */
export function resolveCompactionPressureTokens(
  estimatedPromptTokens: number,
  lastProviderPromptTokens?: number
): number {
  const estimated = Number.isFinite(estimatedPromptTokens)
    ? Math.max(0, Math.floor(estimatedPromptTokens))
    : 0;
  if (
    lastProviderPromptTokens === undefined ||
    !Number.isFinite(lastProviderPromptTokens) ||
    lastProviderPromptTokens <= 0
  ) {
    return estimated;
  }
  return Math.max(estimated, Math.floor(lastProviderPromptTokens));
}

/**
 * Pressure for the post-tail preflight. The provider-reported floor measures
 * the history as it was BEFORE a compaction in this same assemble; applying it
 * to the rewritten history would force a second, aggressive compaction right
 * after the first (estimate ~42k vs floor ~145k). After
 * a rewrite the calibrated estimate is the only measurement of the new
 * prompt; a real overflow is still caught by the provider-rejection recovery.
 */
export function resolvePreflightPressureTokens(input: {
  estimatedPromptTokens: number;
  compactedThisAssemble: boolean;
  withProviderFloor: (estimate: number) => number;
}): number {
  if (input.compactedThisAssemble) return Math.max(0, Math.floor(input.estimatedPromptTokens));
  return input.withProviderFloor(input.estimatedPromptTokens);
}

/**
 * Mid-epoch structural rewrite is forbidden by default: re-slicing
 * `recent` every pressure turn cold-starts the cache. Long agent runs still need
 * to re-bridge when the live history has grown enough that append-only would
 * miss the budget again — the class Claude / Cursor / Codex handle mid-task.
 *
 * Growth is measured on raw history tokens (not the calibrated prompt estimate),
 * so a caller passing a sticky high estimate cannot force a rewrite every turn.
 */
export const MIN_POST_COMPACTION_GROWTH_TOKENS = 2_048;
export const POST_COMPACTION_GROWTH_RATIO = 0.12;
/** Cap mid-epoch re-bridge growth as a fraction of budget (local + remote). */
export const POST_COMPACTION_GROWTH_MAX_RATIO = 0.2;

export function resolvePostCompactionGrowthThreshold(budgetTokens: number): number {
  const budget = Number.isFinite(budgetTokens) ? Math.max(0, Math.floor(budgetTokens)) : 0;
  if (budget <= 0) return MIN_POST_COMPACTION_GROWTH_TOKENS;
  const target = Math.floor(budget * POST_COMPACTION_GROWTH_RATIO);
  const maxGrowth = Math.floor(budget * POST_COMPACTION_GROWTH_MAX_RATIO);
  // Toy thresholds (tests pass `1`) must not yield a 0-token gate — that
  // re-opens mid-epoch splicing on every append.
  if (maxGrowth < MIN_POST_COMPACTION_GROWTH_TOKENS) {
    return MIN_POST_COMPACTION_GROWTH_TOKENS;
  }
  return Math.min(maxGrowth, Math.max(MIN_POST_COMPACTION_GROWTH_TOKENS, target));
}

/**
 * Soft ceiling for the raw `recent` slice after a bridge (history tokens only —
 * system prompt / tools are assembled later). Keep-by-turns alone retains many
 * 30kB reads (~78k prompt tokens left after bridging 101k).
 *
 * All bounds are **fractions of the live prompt budget** so the same rule works
 * for local ~100k windows and remote 200k+ providers (Claude Opus, etc.) —
 * no absolute token caps tuned to one window.
 */
export const POST_COMPACTION_KEEP_TOKEN_RATIO = 0.38;
/** Lower clamp: always try to leave at least this fraction for recent work. */
export const POST_COMPACTION_KEEP_MIN_RATIO = 0.15; // @provenance design
/** Upper clamp: keep must not eat the whole budget (system/tools/output need room). */
export const POST_COMPACTION_KEEP_MAX_RATIO = 0.5; // @provenance design

export function resolvePostCompactionKeepTokenBudget(budgetTokens: number): number {
  const budget = Number.isFinite(budgetTokens) ? Math.max(0, Math.floor(budgetTokens)) : 0;
  if (budget <= 0) return 0;
  const target = Math.floor(budget * POST_COMPACTION_KEEP_TOKEN_RATIO);
  const minKeep = Math.floor(budget * POST_COMPACTION_KEEP_MIN_RATIO);
  const maxKeep = Math.floor(budget * POST_COMPACTION_KEEP_MAX_RATIO);
  return Math.min(maxKeep, Math.max(minKeep, target));
}

/**
 * Provider context overflow: compact to this target before any positional hard
 * cut. A fraction of the window the provider actually accepts (the learned
 * limit when the error reported one, else the effective prompt budget), so the
 * retry has headroom for the system prompt, tools, tail and the completion —
 * the same rule for a local ~64k window and a hosted 200k one.
 */
export const OVERFLOW_COMPACTION_TARGET_RATIO = 0.7; // @provenance design

export function resolveOverflowCompactionTargetTokens(
  contextBudgetTokens: number,
  learnedLimitTokens?: number
): number {
  const budget = Number.isFinite(contextBudgetTokens)
    ? Math.max(1, Math.floor(contextBudgetTokens))
    : 1;
  const window =
    learnedLimitTokens !== undefined &&
    Number.isFinite(learnedLimitTokens) &&
    learnedLimitTokens > 0
      ? Math.min(budget, Math.floor(learnedLimitTokens))
      : budget;
  return Math.max(1, Math.floor(window * OVERFLOW_COMPACTION_TARGET_RATIO));
}

/**
 * Shrink semantic keep-turns until the recent slice fits `maxRecentTokens`, or
 * until `minKeepRecentTurns`. Pure — callers still own `findRecentSemanticStart`
 * for the final splice. Excess turns move into the bridged region (richer seed).
 */
export function shrinkKeepRecentTurnsForTokenBudget(options: {
  messages: readonly ProviderMessage[];
  keepRecentTurns: number;
  maxRecentTokens: number;
  estimateTokens: (message: ProviderMessage) => number;
  minKeepRecentTurns?: number;
}): { keepRecentTurns: number; recentTokens: number } {
  const minKeep =
    options.minKeepRecentTurns !== undefined
      ? Math.max(1, Math.floor(options.minKeepRecentTurns))
      : MIN_COMPACTION_KEEP_RECENT_TURNS;
  let keep = Math.max(minKeep, Math.floor(options.keepRecentTurns));
  const maxTokens = Math.max(0, Math.floor(options.maxRecentTokens));

  const measure = (keepTurns: number): number => {
    const start = findRecentSemanticStart(options.messages as ProviderMessage[], keepTurns);
    return options.messages
      .slice(start)
      .reduce((sum, message) => sum + options.estimateTokens(message), 0);
  };

  let recentTokens = measure(keep);
  while (keep > minKeep && recentTokens > maxTokens) {
    keep -= 1;
    recentTokens = measure(keep);
  }
  return { keepRecentTurns: keep, recentTokens };
}

/**
 * Slim oversized tool bodies inside the keep window at bridge commit.
 * Built on `DEFAULT_TAIL_TOOL_RESULT_SLIM` — do not fork.
 */
export const COMPACTION_KEEP_TOOL_SLIM: TailToolResultSlimConfig = {
  ...DEFAULT_TAIL_TOOL_RESULT_SLIM
};

export function shouldAllowMidEpochStructuralCompaction(options: {
  /** User `/compact` — always pay the re-prefill. */
  bypassEpochGate?: boolean;
  /** Model-bridge epoch already elapsed. */
  modelBridgeAllowed: boolean;
  /** Prompt is over the live budget (or force/pressure path). */
  tokenPressure: boolean;
  /** Raw history token estimate NOW (sum of live messages). */
  historyTokens: number;
  /** Raw history tokens recorded at the last structural bridge/retain. */
  tokensAtLastStructuralCompaction: number | undefined;
  /** Prompt budget — sizes the growth threshold. */
  budgetTokens: number;
}): boolean {
  if (options.bypassEpochGate || options.modelBridgeAllowed) return true;
  if (!options.tokenPressure) return false;
  const last = options.tokensAtLastStructuralCompaction;
  if (last === undefined) return true;
  const growth = Math.max(0, Math.floor(options.historyTokens) - Math.floor(last));
  return growth >= resolvePostCompactionGrowthThreshold(options.budgetTokens);
}

/**
 * How the context-bridge text is produced.
 *
 * Model polish is append-turn-only. A cold isolated `bridge-side` family
 * (own system prompt, the compacted region as the body, no live tool block)
 * evicts the single-slot KV cache and then prefills tens of thousands of
 * tokens (`cache_n = 0`). The deterministic seed is always
 * available and always correct, so it is the fallback — never a second
 * prompt family.
 */
export type ContextBridgePolishMode = "append-turn" | "deterministic";

export function resolveContextBridgePolishMode(input: {
  hasLiveSurface: boolean;
  estimatedTokens: number;
  contextCeilingTokens?: number | undefined;
  overheadTokens?: number;
}): ContextBridgePolishMode {
  if (!input.hasLiveSurface) return "deterministic";
  const overhead = input.overheadTokens ?? BRIDGE_APPEND_TURN_OVERHEAD_TOKENS;
  if (
    input.contextCeilingTokens !== undefined &&
    input.estimatedTokens + overhead > input.contextCeilingTokens
  ) {
    return "deterministic";
  }
  return "append-turn";
}
