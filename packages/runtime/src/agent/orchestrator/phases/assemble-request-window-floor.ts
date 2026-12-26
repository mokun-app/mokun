/**
 * The first check of an assemble pass: does the fixed part of the request fit
 * the window the model serves? Compaction only shrinks history, so a request
 * whose system prompt, tool block and new user message already exceed the
 * window ends here as its own failure, before any recovery budget is spent and
 * before the provider is asked.
 */

import type { OwnerCallbacksHost } from "../host-owner-callbacks.js";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { ContextWindowTooSmallError } from "../../../provider/openai-error-mapping.js";
import { getTokenEstimateCalibration } from "../../../models/token-calibration.js";
import {
  estimatePromptTokens,
  judgeFixedRequestFit,
  neededWindowTokens,
  resolveEffectivePromptBudget
} from "../../turn/provider-limits/provider-payload-policy.js";
import {
  resetLearnedProviderContextLimit,
  getLearnedProviderContextLimit
} from "../../turn/history/prompt-compaction-policy.js";
import type { AssembleContextBudgetInput } from "./context-budget-compaction.js";
import type { TurnContext } from "./types.js";

type WindowHost = OwnerCallbacksHost<
  "getMaxPromptTokens" | "getServedContextTokens" | "prepareServingModel"
>;

/** System messages and the newest user message: what every request carries whatever the history holds. */
function fixedRequestMessages(history: readonly ProviderMessage[]): ProviderMessage[] {
  const lastUser = history.findLastIndex((message) => message.role === "user");
  return history.filter((message, index) => message.role === "system" || index === lastUser);
}

function servedWindowOf(host: WindowHost, input: AssembleContextBudgetInput): number | undefined {
  const served = host.owner.getServedContextTokens?.(input.role, input.selectedModel);
  if (typeof served !== "number" || !Number.isFinite(served) || served <= 0) return undefined;
  return Math.floor(served);
}

/**
 * The prompt budget of this pass. When the fixed request does not fit the
 * window as known, the window is read again from the server first (a model
 * reloaded with a larger context is the usual cause of a stale one); only a
 * request that still does not fit throws `ContextWindowTooSmallError`.
 */
export async function resolvePromptBudgetForFixedRequest(
  host: WindowHost,
  input: AssembleContextBudgetInput,
  serveView: (messages: ProviderMessage[]) => ProviderMessage[]
): Promise<number> {
  const { selectedModel, modelProfile } = input;
  const floorTokens = Math.round(
    estimatePromptTokens(serveView(fixedRequestMessages(input.historyMessages)), input.toolSpecs) *
      getTokenEstimateCalibration(selectedModel)
  );
  const budgetNow = () =>
    resolveEffectivePromptBudget(modelProfile, host.owner.getMaxPromptTokens?.(), selectedModel);
  const verdictNow = () => {
    const window = servedWindowOf(host, input);
    if (window === undefined) return { fits: true as const };
    const learned = getLearnedProviderContextLimit(selectedModel);
    return {
      window,
      verdict: judgeFixedRequestFit({
        floorTokens,
        windowTokens: learned === undefined ? window : Math.min(window, learned),
        promptBudgetTokens: budgetNow(),
        modelId: selectedModel
      })
    };
  };
  const first = verdictNow();
  if ("fits" in first || first.verdict.fits) return budgetNow();
  await host.owner.prepareServingModel?.(input.role, selectedModel, { force: true });
  let second = verdictNow();
  if (
    !("fits" in second) &&
    !second.verdict.fits &&
    getLearnedProviderContextLimit(selectedModel)
  ) {
    // A limit learned from an earlier rejection may predate a reload: drop it and let the next overflow re-learn it.
    resetLearnedProviderContextLimit(selectedModel);
    second = verdictNow();
  }
  if ("fits" in second || second.verdict.fits) return budgetNow();
  throw new ContextWindowTooSmallError(second.window, second.verdict.neededWindowTokens);
}

/**
 * The failure for a run whose request cannot be made to fit after compaction
 * freed what it could: the fixed part plus what the run has gathered leaves no
 * useful reply. Same kind and remedy as a fixed part that never fit — the
 * person needs a model or context with more room — with the window the turn
 * was served and the smallest one that would hold the request as it stands.
 */
export function contextFullError(
  host: OwnerCallbacksHost<"getServedContextTokens">,
  tctx: Pick<
    TurnContext,
    "role" | "selectedModel" | "contextBudget" | "requestMessages" | "toolSpecs"
  >
): ContextWindowTooSmallError {
  const { selectedModel, contextBudget } = tctx;
  const floorTokens = Math.round(
    estimatePromptTokens(tctx.requestMessages, tctx.toolSpecs) *
      getTokenEstimateCalibration(selectedModel)
  );
  const served = host.owner.getServedContextTokens?.(tctx.role, selectedModel);
  const windowTokens =
    typeof served === "number" && Number.isFinite(served) && served > 0
      ? Math.floor(served)
      : (getLearnedProviderContextLimit(selectedModel) ?? contextBudget);
  const needed = neededWindowTokens({
    floorTokens,
    windowTokens,
    promptBudgetTokens: contextBudget,
    modelId: selectedModel
  });
  return new ContextWindowTooSmallError(windowTokens, Math.max(needed, windowTokens + 1));
}
