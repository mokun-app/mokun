/**
 * Retry after the provider rejected a request for its size.
 *
 * A "prompt + max_tokens > window" 400 whose prompt fits on its own is a
 * completion problem: the retry asks for fewer tokens and keeps the history
 * (and its KV prefix) byte-for-byte. Everything else compacts first, with the
 * ladder in `stream-turn-overflow-compaction.ts`.
 */

import type { OwnerCallbacksHost } from "../host-owner-callbacks.js";
import {
  estimatePromptTokens,
  planCompletionShrinkRetry,
  planOutputCapRetry
} from "../../turn/provider-limits/provider-payload-policy.js";
import { getProviderDiagnostics } from "../../../provider/openai-error-mapping.js";
import {
  getTokenEstimateCalibration,
  recordTokenEstimateObservation
} from "../../../models/token-calibration.js";
import {
  isRecoverableContextOverflowRejection,
  parseProviderContextBreakdown,
  parseProviderContextLimitTokens,
  recordProviderContextLimit
} from "../../turn/history/prompt-compaction-policy.js";
import {
  parseProviderOutputCapTokens,
  recordProviderOutputCap
} from "../../turn/provider-limits/provider-output-cap.js";
import { buildProviderRetryRecoveryMode } from "../../policy/recovery/recovery-mode.js";
import { setStructuredRunControl, type RunControlHost } from "../run-controls.js";
import { rollbackTurnForRecovery } from "../turn-budget-rollback.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";
import { contextFullError } from "./assemble-request-window-floor.js";
import { retryAfterRecovery } from "./complete-turn.js";
import {
  stopAfterExhaustedStreamRecovery,
  type StreamStopHost
} from "./stream-turn-gates-shared.js";
import { compactAfterProviderRejection } from "./stream-turn-overflow-compaction.js";
import type { OrchestratorHost, StreamTurnOutcome, TurnContext } from "./types.js";
import { spendRecovery } from "../../turn/run/recovery-engine.js";
import { RECOVERY_BUDGETS, forSubject } from "../../turn/run/recovery-budgets.js";

export type ContextPressureHost = RunControlHost &
  CompactForContextPressureHost &
  StreamStopHost &
  Pick<OrchestratorHost, "recordRecovery" | "transitionTurn"> &
  OwnerCallbacksHost<"getServedContextTokens">;

/** Parses the rejection, records what it taught, and decides whether shrinking max_tokens suffices. */
function learnFromProviderRejection(
  tctx: TurnContext,
  error: unknown
): { overflow: boolean; learnedLimit: number | undefined; completionOnly: boolean } {
  const { selectedModel } = tctx;
  const overflow = isRecoverableContextOverflowRejection(error);
  const breakdown = overflow ? parseProviderContextBreakdown(error) : undefined;
  const learnedLimit = parseProviderContextLimitTokens(error);
  if (learnedLimit !== undefined) {
    recordProviderContextLimit(learnedLimit, selectedModel);
  }
  if (breakdown) {
    // The server counted this very request: the one exact measurement of it.
    recordTokenEstimateObservation(
      selectedModel,
      tctx.calibrationEstimatedTokens,
      breakdown.promptTokens,
      tctx.calibrationPromptChars
    );
  }
  // Shrinking is the first remedy only; the same rejection again compacts.
  const completionOnly =
    breakdown !== undefined &&
    tctx.providerPayloadRejectionRetries === 0 &&
    planCompletionShrinkRetry({
      breakdown,
      modelProfile: tctx.modelProfile,
      modelId: selectedModel
    }) !== undefined;
  return { overflow, learnedLimit, completionOnly };
}

function armContextPressureRetry(host: RunControlHost, overflow: boolean): void {
  const mode = buildProviderRetryRecoveryMode(
    overflow
      ? "The provider rejected the previous request because the prompt exceeded the live model context window."
      : "The provider rejected or timed out because the conversation history / serialized payload was too large."
  );
  setStructuredRunControl(
    host,
    "provider-retry",
    {
      kind: "recovery-mode",
      mode,
      evidence: "Mokun compacted history and is retrying."
    },
    { oneShot: true }
  );
}

export async function retryAfterContextPressure(
  host: ContextPressureHost,
  tctx: TurnContext,
  error: unknown
): Promise<StreamTurnOutcome> {
  const { loopCtx, selectedModel } = tctx;
  // An output cap bounds the completion only: it never names a window and never
  // compacts. It retries once with the cap in force, or surfaces when the
  // request already respected it.
  const outputCap = parseProviderOutputCapTokens(error);
  if (outputCap !== undefined) {
    recordProviderOutputCap(outputCap, selectedModel);
    return retryWithOutputCap(host, tctx, error, outputCap);
  }
  const { overflow, learnedLimit, completionOnly } = learnFromProviderRejection(tctx, error);
  const recovery = spendRecovery(
    host,
    forSubject(RECOVERY_BUDGETS.providerPayload, loopCtx.output.turnCount),
    {
      kind: "provider_retry",
      subject: overflow ? "provider context overflow" : "provider payload rejection",
      causeCode: overflow ? "provider_context_overflow" : "provider_payload_rejected",
      cause: unknownErrorMessage(error),
      remedy: completionOnly
        ? "retry with a smaller max_tokens against the prompt the server counted"
        : overflow
          ? "force compact recent history against the live context window and retry"
          : "compact recent history and retry the same logical turn"
    }
  );
  tctx.providerPayloadRejectionRetries = recovery.attempt;
  if (!recovery.allowed) {
    if (overflow) throw contextFullError(host, tctx);
    return stopAfterExhaustedStreamRecovery(host, tctx, { cause: "provider_rejection" });
  }
  if (!completionOnly) {
    await compactForContextPressure(host, tctx, error, { overflow, learnedLimit });
    armContextPressureRetry(host, overflow);
  }
  const retry = retryAfterRecovery(recovery);
  rollbackTurnForRecovery(loopCtx, retry);
  host.transitionTurn(
    "assembling",
    overflow ? "provider_context_overflow_retry" : "provider_payload_retry"
  );
  return retry;
}

function retryWithOutputCap(
  host: Pick<OrchestratorHost, "recordRecovery" | "transitionTurn"> & StreamStopHost,
  tctx: TurnContext,
  error: unknown,
  outputCap: number
): StreamTurnOutcome {
  const { loopCtx } = tctx;
  const completion = planOutputCapRetry({
    outputCapTokens: outputCap,
    requestedMaxTokens: tctx.completionMaxTokens
  });
  if (completion === undefined) throw error;
  const recovery = spendRecovery(
    host,
    forSubject(RECOVERY_BUDGETS.providerOutputCap, loopCtx.output.turnCount),
    {
      kind: "provider_retry",
      subject: "provider output cap",
      causeCode: "provider_output_cap",
      cause: unknownErrorMessage(error),
      remedy: `retry with max_tokens at the model's output cap (${completion})`
    }
  );
  if (!recovery.allowed) {
    return stopAfterExhaustedStreamRecovery(host, tctx, { cause: "provider_rejection" });
  }
  const retry = retryAfterRecovery(recovery);
  rollbackTurnForRecovery(loopCtx, retry);
  host.transitionTurn("assembling", "provider_output_cap_retry");
  return retry;
}

type CompactForContextPressureHost = Pick<
  OrchestratorHost,
  "afterStructuralCompaction" | "history" | "systemPrompt"
> &
  OwnerCallbacksHost<"prepareServingModel">;

async function compactForContextPressure(
  host: CompactForContextPressureHost,
  tctx: TurnContext,
  error: unknown,
  pressure: { overflow: boolean; learnedLimit: number | undefined }
): Promise<void> {
  const { role, selectedModel, requestMessages, contextBudget, toolSpecs } = tctx;
  const { overflow, learnedLimit } = pressure;
  if (overflow && learnedLimit === undefined) {
    // The server named no window: re-probe it past the discovery cache so
    // the retry's assemble budgets against what is served, not a stale or
    // assumed window.
    await host.owner.prepareServingModel?.(role, selectedModel, { force: true });
  }
  const diagnostics = getProviderDiagnostics(error);
  const payloadKb =
    typeof diagnostics?.payloadBytes === "number"
      ? `${Math.round(diagnostics.payloadBytes / 1024)}KB`
      : "unknown size";
  const calibration = getTokenEstimateCalibration(selectedModel);
  const rejection = await compactAfterProviderRejection({
    history: host.history,
    role,
    overflow,
    contextBudget,
    learnedLimit,
    attempt: tctx.providerPayloadRejectionRetries,
    reason: overflow
      ? `the provider rejected the request because it exceeded the live context window${
          learnedLimit ? ` (${learnedLimit} tokens)` : ""
        }`
      : `the provider rejected or timed out under payload/history pressure at ${payloadKb} / ${requestMessages.length} messages`,
    estimateRequestTokens: async () =>
      Math.round(
        estimatePromptTokens(
          await host.history.buildRequestMessages(host.systemPrompt),
          toolSpecs
        ) * calibration
      )
  });
  // The rewrite (bridge, retention or hard cut) is a structural compaction:
  // the one post-compaction step re-commits the submit context and
  // re-hydrates files, appended after any shrink so they keep full bodies and
  // counted against the target the compaction aimed at (raw tokenizer units).
  await host.afterStructuralCompaction(
    rejection.bridgeSummary,
    rejection.rehydrationRoomTokens !== undefined
      ? Math.floor(rejection.rehydrationRoomTokens / calibration)
      : undefined
  );
}
