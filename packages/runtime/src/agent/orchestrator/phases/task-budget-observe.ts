import { withEstimatedCost } from "../../../models/usage-cost-estimate.js";
import type { ProviderUsageReport } from "../../../contracts/provider-usage.js";
import { observeTurnCost, snapshotTaskBudget } from "../task-budget.js";
import type { OrchestratorHost, TurnContext, TurnOutcome } from "./types.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";

/**
 * Fold this turn's provider usage into the submit **meter** and broadcast it.
 *
 * Never steers or soft-stops the run. Stuck work is owned by loop detection
 * (`LoopGuard`, the explore budget, failure recovery) — see
 * `task-budget.ts`.
 *
 * Idempotent per turn: `run-loop.ts` also observes on every REJECTED turn, and a
 * turn that both got rejected and reached a success path must only be counted
 * once.
 */
export function applyTaskBudgetObservation(
  host: Pick<OrchestratorHost, "eventEmitter" | "gateway" | "gatewayForRole" | "history" | "id"> &
    SubmitInputHost<"traceSubmitId">,
  tctx: TurnContext
): TurnOutcome | undefined {
  if (tctx.taskBudgetObservedThisTurn) return undefined;
  tctx.taskBudgetObservedThisTurn = true;
  const modelBudget = tctx.modelProfile?.recommendedMaxPromptTokens ?? 8_192;
  const promptTokens = host.history.getLastProviderPromptTokens?.() ?? 0;
  const completionTokens =
    typeof tctx.streamHandler.getCompletionTokenCount === "function"
      ? tctx.streamHandler.getCompletionTokenCount()
      : 0;

  // `turnStart` is stamped in the assembling phase, so this covers prefill,
  // generation, and tool execution for the turn that just ended.
  const turnElapsedMs = tctx.turnStart > 0 ? Math.max(0, Date.now() - tctx.turnStart) : 0;

  observeTurnCost(tctx.loopCtx.taskBudget, { promptTokens, completionTokens }, modelBudget, {
    turnElapsedMs
  });

  // A request nobody answered (host out of reach, refused) used nothing: entering it without
  // numbers would make the sums of the whole run unknown.
  const answered = tctx.lastProviderUsage !== undefined || completionTokens > 0;
  host.eventEmitter.emit({
    type: "stream_telemetry",
    orchestratorId: host.id,
    taskBudget: snapshotTaskBudget(tctx.loopCtx.taskBudget, modelBudget),
    ...(answered
      ? { usageTurn: { submitId: host.submitInput.traceSubmitId, ...turnUsage(host, tctx) } }
      : {})
  });

  return undefined;
}

/** An unpriced hosted turn gets a models.dev estimate; local stays tokens-only. */
function turnUsage(
  host: Pick<OrchestratorHost, "gateway" | "gatewayForRole">,
  tctx: TurnContext
): ProviderUsageReport {
  const gateway = host.gatewayForRole?.(tctx.role) ?? host.gateway;
  const provider = gateway.getProviderIdentity?.();
  const endpointUrl = gateway.getEndpointUrl?.();
  return withEstimatedCost(tctx.lastProviderUsage ?? {}, {
    model: tctx.selectedModel,
    ...(provider ? { provider } : {}),
    ...(endpointUrl ? { endpointUrl } : {})
  });
}
