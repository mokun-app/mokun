/**
 * History recovery after the provider rejected a request for its size.
 *
 * Context overflow compacts to a target below the window the provider accepts
 * FIRST; the positional hard cut (keep the last 6–10 messages, truncate bodies)
 * runs only when that compaction cannot bring the request under the target.
 * A serialized-payload rejection (bytes / timeout, not tokens) keeps the hard
 * cut: a bridge does not shrink one oversized message.
 */

import type { ModelRole } from "../../../models/types.js";
import type {
  HistoryCompactionOptions,
  HistoryCompactionResult
} from "../../turn/history/history-manager-types.js";
import {
  PROMPT_BUDGET_AGGRESSIVE_KEEP_RECENT_TURNS,
  resolveOverflowCompactionTargetTokens
} from "../../turn/history/prompt-compaction-policy.js";

export interface ProviderRejectionHistory {
  maybeCompactHistory(
    role: ModelRole,
    thresholdTokens: number,
    options: HistoryCompactionOptions
  ): Promise<HistoryCompactionResult>;
  retainRecentMessagesForPayload(
    reason: string,
    recentMessages: number,
    options?: { minMessages?: number }
  ): void;
  shrinkMessagesForProviderPayload(maxCharsPerMessage: number): void;
}

export interface ProviderRejectionCompactionInput {
  history: ProviderRejectionHistory;
  role: ModelRole;
  /** Context-window overflow (tokens) vs a serialized-payload rejection (bytes). */
  overflow: boolean;
  contextBudget: number;
  /** Window the provider reported in the overflow error, when it did. */
  learnedLimit?: number | undefined;
  /** 1-based rejection retry this submit — later attempts cut harder. */
  attempt: number;
  reason: string;
  /** Calibrated token estimate of the request the retry would send now. */
  estimateRequestTokens: () => Promise<number>;
}

export interface ProviderRejectionCompactionOutcome {
  bridgeSummary?: string;
  /** True when the positional retention + body shrink ran. */
  hardCut: boolean;
  /**
   * Overflow only: tokens left between the rewritten request and the target it
   * was compacted to — all that post-compaction re-hydration may add back.
   */
  rehydrationRoomTokens?: number;
}

export async function compactAfterProviderRejection(
  input: ProviderRejectionCompactionInput
): Promise<ProviderRejectionCompactionOutcome> {
  const firstAttempt = input.attempt <= 1;
  const keepRecentMessages = firstAttempt ? 10 : 6;
  let bridgeSummary: string | undefined;
  let target: number | undefined;
  const outcome = async (hardCut: boolean): Promise<ProviderRejectionCompactionOutcome> => ({
    ...(bridgeSummary ? { bridgeSummary } : {}),
    hardCut,
    ...(target !== undefined
      ? { rehydrationRoomTokens: Math.max(0, target - (await input.estimateRequestTokens())) }
      : {})
  });
  if (input.overflow) {
    target = resolveOverflowCompactionTargetTokens(input.contextBudget, input.learnedLimit);
    // No `bridgeTurn` on purpose: the provider just rejected this prompt for
    // exceeding the window, so replaying it as an append-turn prefix would 400
    // again; the compaction owner commits the deterministic seed instead of a
    // cold isolated `bridge-side` family.
    // The epoch gate is bypassed: a rewrite happens either way, and a bridge
    // keeps more than the hard cut it replaces.
    const bridged = await input.history.maybeCompactHistory(input.role, target, {
      trigger: "overflow",
      force: true,
      tokenPressure: true,
      bypassEpochGate: true,
      estimatedTokens: target + 1,
      keepRecentTurns: PROMPT_BUDGET_AGGRESSIVE_KEEP_RECENT_TURNS,
      fallbackRecentMessages: keepRecentMessages
    });
    bridgeSummary = bridged.summary;
    if (bridged.compacted && (await input.estimateRequestTokens()) <= target) {
      return outcome(false);
    }
  }
  hardCutHistory(input.history, input.reason, input.attempt);
  return outcome(true);
}

/**
 * The positional cut: keep the last 6–10 messages and truncate bodies, harder
 * on a later attempt. Shared by the reactive provider-rejection path and the
 * pre-send rung that runs when bridge compaction left no room for a reply.
 */
export function hardCutHistory(
  history: Pick<
    ProviderRejectionHistory,
    "retainRecentMessagesForPayload" | "shrinkMessagesForProviderPayload"
  >,
  reason: string,
  attempt: number
): void {
  const firstAttempt = attempt <= 1;
  history.retainRecentMessagesForPayload(reason, firstAttempt ? 10 : 6, {
    minMessages: firstAttempt ? 8 : 4
  });
  history.shrinkMessagesForProviderPayload(firstAttempt ? 12_000 : 4_000);
}
