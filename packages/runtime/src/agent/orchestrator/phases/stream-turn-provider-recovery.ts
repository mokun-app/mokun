/**
 * Recovery ladder for a failed provider call: output rejection, system
 * placement, image input, context pressure, mid-stream transport and content
 * inspection each re-ask the same logical turn on their own budget.
 */

import {
  retryAfterContextPressure,
  type ContextPressureHost
} from "./stream-turn-context-pressure.js";
import {
  isRecoverableContentInspectionRejection,
  isRecoverableProviderContextPressure,
  PROVIDER_CONTENT_INSPECTION_RETRY_LIMIT
} from "../prompt-compaction-policy.js";
import { gatewayEndpointUrl } from "../../../models/serving-model-registry.js";
import {
  canRemediateStrictLeadingSystem,
  recordLearnedSystemPlacement
} from "../../../models/system-placement-capability.js";
import {
  canRemediateImageInputUnsupported,
  recordLearnedVisionServingUnavailable
} from "../../../models/vision-serving-capability.js";
import type { StreamTurnOutcome, OrchestratorHost, TurnContext } from "./types.js";
import { buildProviderRetryRecoveryMode, type RecoveryModeState } from "../recovery-mode.js";
import type { RecoveryEvent } from "../recovery-engine.js";
import { setStructuredRunControl, type RunControlHost } from "../run-controls.js";
import {
  buildTransportRecoveryPlan,
  describeTransportFailure,
  retryAfterTooLongDiscard,
  TRANSPORT_STREAM_RECOVERY_BUDGET_KEY,
  waitForTransportRetry
} from "../stream-transport-recovery.js";
import {
  extractRetryAfterMs,
  isTransientProviderError,
  resolveHostedTransportPolicy,
  transportRecoveryLimit,
  TRANSPORT_RETRY_AFTER_MAX_MS
} from "../../../provider/hosted-transport-policy.js";
import { retryAfterRecovery } from "./complete-turn.js";
import {
  stopAfterExhaustedStreamRecovery,
  type StreamStopHost
} from "./stream-turn-gates-shared.js";
import { rollbackTurnForRecovery } from "../turn-budget-rollback.js";
import { completeAbortedTurn } from "./abort-summary.js";
import {
  isLocalRequestFailure,
  isRefusedByLocalServer
} from "../../../provider/openai-error-mapping.js";
import { isModelOutputRejection } from "../../../provider/provider-errors.js";
import {
  retryRejectedModelOutput,
  type RejectedModelOutputHost
} from "./stream-turn-rejected-output.js";
import type { withEstimatedCost } from "../../../models/usage-cost-estimate.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";
import type { ServingCapabilityIdentity } from "../../../provider/request-context-identity.js";

/** Trace facts for one provider request (OTel provider span / usage metrics read them). */
export interface ProviderTraceFacts {
  model: string;
  durationMs: number;
  usage?: ReturnType<typeof withEstimatedCost>;
}

type ProviderRetryHost = RunControlHost &
  Pick<OrchestratorHost, "recordRecovery" | "transitionTurn">;

type RejectionRetryHost = ProviderRetryHost & StreamStopHost & Pick<OrchestratorHost, "history">;

type TransportFailureHost = StreamStopHost &
  RunControlHost &
  Parameters<typeof completeAbortedTurn>[0] &
  Pick<
    OrchestratorHost,
    | "discardVisibleAssistantTurn"
    | "eventEmitter"
    | "gateway"
    | "gatewayForRole"
    | "loopGuard"
    | "recordRecovery"
  >;

export type ProviderRecoveryHost = ContextPressureHost &
  RejectedModelOutputHost &
  TransportFailureHost &
  ProviderRetryHost &
  RejectionRetryHost;

/**
 * A transient provider failure (dropped stream, endpoint not serving, overload,
 * passing rate limit): discard the partial turn and
 * retry after backoff (the provider's `Retry-After` when it sent one), on a
 * budget that tool progress refunds. A spent budget ends as a blocked stop.
 */
async function retryAfterTransportFailure(
  host: TransportFailureHost,
  tctx: TurnContext,
  error: unknown
): Promise<StreamTurnOutcome> {
  const { role, loopCtx } = tctx;
  const ctx = tctx.abortSignal;
  const endpoint = gatewayEndpointUrl(host.gatewayForRole?.(role) ?? host.gateway);
  const policy = resolveHostedTransportPolicy(
    endpoint !== undefined ? { baseUrl: endpoint } : undefined
  );
  // The failure itself is the answer once the ladder cannot help: it surfaces as its
  // own failure kind (unreachable, rate limited, …) with the provider's copy.
  if (isRefusedByLocalServer(error)) throw error;
  const requestedWaitMs = extractRetryAfterMs(error);
  if (requestedWaitMs !== undefined && requestedWaitMs > TRANSPORT_RETRY_AFTER_MAX_MS) {
    host.discardVisibleAssistantTurn(undefined, {
      code: "transport_retry",
      transport: retryAfterTooLongDiscard(requestedWaitMs)
    });
    throw error;
  }
  const recovery = host.recordRecovery(
    {
      kind: "provider_retry",
      ...describeTransportFailure(error),
      budgetKey: TRANSPORT_STREAM_RECOVERY_BUDGET_KEY,
      cause: unknownErrorMessage(error),
      scope: "submit"
    },
    transportRecoveryLimit(policy, error)
  );
  if (!recovery.allowed) throw error;

  const plan = buildTransportRecoveryPlan({
    error,
    attempt: recovery.attempt,
    limit: recovery.limit,
    ...(endpoint ? { baseUrl: endpoint } : {})
  });
  if (plan.mode) {
    loopCtx.armRecoveryMode(plan.mode);
    setStructuredRunControl(
      host,
      "transport-retry",
      { kind: "recovery-mode", mode: plan.mode, evidence: plan.notice },
      { oneShot: true }
    );
  }
  host.discardVisibleAssistantTurn(undefined, { code: "transport_retry", transport: plan.discard });
  host.loopGuard.recordTurn(false);
  host.eventEmitter.emit({
    type: "status",
    status: "thinking",
    orchestratorId: host.id
  });
  try {
    await waitForTransportRetry(plan, ctx);
  } catch {
    if (ctx.aborted) {
      return completeAbortedTurn(host, tctx);
    }
    throw error;
  }
  if (ctx.aborted) {
    return completeAbortedTurn(host, tctx);
  }
  const retry = retryAfterRecovery(recovery);
  rollbackTurnForRecovery(loopCtx, retry);
  host.transitionTurn("assembling", "provider_transport_retry");
  return retry;
}

/** Arms the provider-retry contract, then rolls the turn back for another model call. */
function retryProviderRequest(
  host: ProviderRetryHost,
  tctx: TurnContext,
  recovery: RecoveryEvent,
  mode: RecoveryModeState,
  evidence: string,
  reason: string
): StreamTurnOutcome {
  tctx.loopCtx.armRecoveryMode(mode);
  setStructuredRunControl(
    host,
    "provider-retry",
    { kind: "recovery-mode", mode, evidence },
    {
      oneShot: true
    }
  );
  const retry = retryAfterRecovery(recovery);
  rollbackTurnForRecovery(tctx.loopCtx, retry);
  host.transitionTurn("assembling", reason);
  return retry;
}

/** Chat-template placement: learn-once escalate to leading_only, then retry the same turn. */
function retryWithLeadingOnlySystem(
  host: RejectionRetryHost,
  tctx: TurnContext,
  error: unknown,
  identity: ServingCapabilityIdentity | undefined
): StreamTurnOutcome {
  const { selectedModel } = tctx;
  const recovery = host.recordRecovery(
    {
      kind: "provider_retry",
      subject: "strict leading system placement",
      causeCode: "provider_system_placement",
      budgetKey: `system_placement:${selectedModel}`,
      cause: unknownErrorMessage(error),
      remedy: "fold late system rows via leading_only and retry the same turn",
      scope: "submit"
    },
    1
  );
  if (!recovery.allowed) {
    return stopAfterExhaustedStreamRecovery(host, tctx, { cause: "provider_rejection" });
  }
  recordLearnedSystemPlacement(selectedModel, "leading_only", identity);
  const mode = buildProviderRetryRecoveryMode(
    "The provider rejected the previous request because the chat template allows only a leading system message."
  );
  return retryProviderRequest(
    host,
    tctx,
    recovery,
    mode,
    "Mokun switched to leading-only system placement and is retrying.",
    "provider_system_placement_retry"
  );
}

/** Vision serving: this load has no projector. Learn-once, strip images, retry text-only. */
function retryWithoutImageInput(
  host: RejectionRetryHost,
  tctx: TurnContext,
  error: unknown,
  identity: ServingCapabilityIdentity | undefined
): StreamTurnOutcome {
  const { selectedModel } = tctx;
  const recovery = host.recordRecovery(
    {
      kind: "provider_retry",
      subject: "image input unsupported on serving load",
      causeCode: "provider_vision_serving",
      budgetKey: `vision_serving:${selectedModel}`,
      cause: unknownErrorMessage(error),
      remedy: "strip image_url blocks and retry without multimodal content",
      scope: "submit"
    },
    1
  );
  if (!recovery.allowed) {
    return stopAfterExhaustedStreamRecovery(host, tctx, { cause: "provider_rejection" });
  }
  recordLearnedVisionServingUnavailable(selectedModel, identity);
  host.history.stripImageAttachmentsForTextOnlyServing();
  const mode = buildProviderRetryRecoveryMode(
    "The provider rejected the previous request because image input is not supported on this serving load (e.g. missing mmproj)."
  );
  return retryProviderRequest(
    host,
    tctx,
    recovery,
    mode,
    "Mokun learned this load is text-only for vision, stripped image attachments, and is retrying.",
    "provider_vision_serving_retry"
  );
}

/** Content inspection: shrink recent tool dumps and retry the synthesis turn. */
function retryAfterContentInspection(
  host: RejectionRetryHost,
  tctx: TurnContext,
  error: unknown
): StreamTurnOutcome {
  const recovery = host.recordRecovery(
    {
      kind: "provider_retry",
      subject: "provider content inspection",
      causeCode: "provider_content_inspection",
      budgetKey: `provider_content_inspection:${tctx.loopCtx.output.turnCount}`,
      cause: unknownErrorMessage(error),
      remedy: "shrink recent tool dumps and retry the synthesis turn",
      scope: "submit"
    },
    PROVIDER_CONTENT_INSPECTION_RETRY_LIMIT
  );
  tctx.providerPayloadRejectionRetries = recovery.attempt;
  if (!recovery.allowed) {
    // Persist the shrink so Continue retries from a cleaned window rather
    // than replaying the same inspected payload.
    host.history.commitPayloadShrinkAsDurable();
    return stopAfterExhaustedStreamRecovery(host, tctx, { cause: "provider_rejection" });
  }
  const keepRecentMessages = recovery.attempt === 1 ? 8 : 4;
  host.history.retainRecentMessagesForPayload(
    "the provider rejected the request after content inspection",
    keepRecentMessages,
    { minMessages: recovery.attempt === 1 ? 6 : 3 }
  );
  // Aggressive per-message shrink: inspection usually trips on bulky tool
  // dumps / retrieved research pages, not on the live user brief.
  host.history.shrinkMessagesForProviderPayload(recovery.attempt === 1 ? 6_000 : 2_500);
  const mode = buildProviderRetryRecoveryMode(
    "The provider rejected the previous request after content inspection of the prompt."
  );
  return retryProviderRequest(
    host,
    tctx,
    recovery,
    mode,
    "Mokun trimmed recent tool output and is retrying.",
    "provider_content_inspection_retry"
  );
}

/** Routes a failed provider call to the recovery ladder; rethrows what no rung owns. */
export async function recoverFromProviderError(
  host: ProviderRecoveryHost,
  tctx: TurnContext,
  error: unknown,
  identity: ServingCapabilityIdentity | undefined,
  traceFacts: ProviderTraceFacts
): Promise<StreamTurnOutcome> {
  const ctx = tctx.abortSignal;
  const { selectedModel } = tctx;
  host.traceRecorder?.record({
    type: "provider_error",
    submitId: host.submitInput.traceSubmitId,
    error: unknownErrorMessage(error),
    ...traceFacts
  });
  if (ctx.aborted) {
    return completeAbortedTurn(host, tctx);
  }
  // Layout and request-preparation errors are deterministic and were raised
  // before network I/O. Do not enter either recovery ladder or append a retry
  // notice for them.
  if (isLocalRequestFailure(error)) throw error;
  // The provider refused the model's own output (repeated/unknown parameter,
  // malformed call markup): the malformed-call class, re-asked on its budget.
  if (isModelOutputRejection(error)) return retryRejectedModelOutput(host, tctx, error);
  // Catalog already-strict models skip the placement remediation.
  if (
    !ctx.aborted &&
    canRemediateStrictLeadingSystem(
      error,
      selectedModel,
      tctx.modelProfile.systemPlacement,
      identity
    )
  ) {
    return retryWithLeadingOnlySystem(host, tctx, error, identity);
  }
  // Catalog may say the family supports vision, but this load has no mmproj / projector.
  if (!ctx.aborted && canRemediateImageInputUnsupported(error, selectedModel, identity)) {
    return retryWithoutImageInput(host, tctx, error, identity);
  }
  // Context / history pressure owns the class "request too large" — including
  // timeouts that land on a huge outbound message array. Blind transport
  // retries of the same 200-message prompt just time out again.
  if (!ctx.aborted && isRecoverableProviderContextPressure(error, tctx.contextBudget)) {
    return retryAfterContextPressure(host, tctx, error);
  }
  if (!ctx.aborted && isTransientProviderError(error)) {
    return retryAfterTransportFailure(host, tctx, error);
  }
  if (!ctx.aborted && isRecoverableContentInspectionRejection(error)) {
    return retryAfterContentInspection(host, tctx, error);
  }
  throw error;
}
