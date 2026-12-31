/**
 * Context budget estimation, token compaction, and exact transport measurement.
 */

import type {
  ProviderMessage,
  ProviderToolDefinition
} from "../../../provider/openai-compatible-gateway.js";
import {
  renderProviderBudgetRequest,
  type ProviderPayloadTarget
} from "../../../provider/openai-request-build.js";
import type { ProviderRequestComponentBreakdown } from "../../../provider/openai-request-breakdown.js";
import { resolveEffectiveSystemPlacement } from "../../../models/system-placement-capability.js";
import { gatewayEndpointUrl, servingIdentityOf } from "../../../models/serving-model-registry.js";
import {
  estimatePromptChars,
  hasUsefulCompletionRoom,
  resolveCompletionBudget,
  resolveDesiredTurnMaxTokens
} from "../../turn/provider-limits/provider-payload-policy.js";
import { resolvePreflightPressureTokens } from "../../turn/history/prompt-compaction-policy.js";
import { buildContextBudgetNudge } from "../../context-budget-advisor.js";
import type { CompactionBridgeTurn } from "../../turn/history/history-manager-types.js";
import { buildCompactionBridgeTurn } from "../compaction-bridge-turn.js";
import { resolveSessionReasoningEffort } from "../../thinking-mode-config.js";
import { resolvePromptBudgetForFixedRequest } from "./assemble-request-window-floor.js";
import { compactBeforeSend } from "./assemble-request-compaction.js";
import { appendEphemeralTails } from "./assemble-request-tails.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import {
  type AssembleContextBudgetHost,
  type AssembleContextBudgetInput,
  type BudgetPass,
  type CompactionProgress,
  compactOverBudget,
  createPromptEstimator,
  renderServedRequestView
} from "./context-budget-compaction.js";
import { forSubject, RECOVERY_BUDGETS } from "../../turn/run/recovery-budgets.js";

export { formatResearchModeTail, shouldInjectResearchModeTail } from "./assemble-request-tails.js";

export interface AssembleContextBudgetResult {
  historyMessages: ProviderMessage[];
  contextBudget: number;
  completionMaxTokens: number;
  estimatedPromptTokens: number;
  /** Uncalibrated tokenizer count of `historyMessages` + `toolSpecs` (measured once when the block is the one this pass used). */
  rawPromptTokensFor: (toolSpecs: ProviderToolDefinition[] | undefined) => number;
  /** Characters in the assembled prompt — paired with provider-reported tokens. */
  promptChars: number;
  /** Exact serialized transport body measurement; never used as text pressure. */
  transportBodyBytes: number;
  transportComponents: ProviderRequestComponentBreakdown;
}

/** Native history → the head this turn serves, as the bridge's live prefix and the next `/compact` see it. */
function servedRequestViewOf(
  host: Pick<OrchestratorHost, "acc">,
  input: Pick<AssembleContextBudgetInput, "applyModelFamilySystemHint" | "inbandDialect">
): (messages: ProviderMessage[]) => ProviderMessage[] {
  return (messages) => renderServedRequestView(host, input, messages);
}

type TransportMeasurement = ReturnType<typeof renderProviderBudgetRequest>;

/** The request the pass is converging on. */
interface BudgetState extends CompactionProgress {
  completionMaxTokens: number;
  transportMeasurement: TransportMeasurement;
}

/**
 * Compaction runs its summary call as an append-turn on the live conversation:
 * same system prompt, same tool block, same template kwargs, so the server
 * keeps the cache instead of prefilling a fifth prompt family from scratch on
 * the single slot.
 */
function buildBridgeTurn(
  host: AssembleContextBudgetHost,
  input: AssembleContextBudgetInput,
  abortSignal: AbortSignal,
  renderLivePrefix: (messages: ProviderMessage[]) => ProviderMessage[]
): CompactionBridgeTurn {
  return buildCompactionBridgeTurn(host, {
    role: input.role,
    modelId: input.selectedModel,
    modelProfile: input.modelProfile,
    tools: input.toolSpecs,
    enableThinking: input.sessionTemplateThinking,
    reasoningEffort: sessionReasoningEffortOf(host, input),
    renderLivePrefix,
    abortSignal
  });
}

/** The effort the wire carries (stream-turn-provider.ts): the budget estimate must measure the same bytes. */
function sessionReasoningEffortOf(
  host: AssembleContextBudgetHost,
  input: AssembleContextBudgetInput
): ReturnType<typeof resolveSessionReasoningEffort> {
  return resolveSessionReasoningEffort({
    thinkingDemoted: host.submitInput.thinkingDemotedThisSubmit,
    templateThinking: input.sessionTemplateThinking,
    reasoningEffort: host.reasoningEffort,
    disableEffort: host.submitInput.reasoningDisableEffort
  });
}

function applyContextBudgetNudge(pass: BudgetPass, compactionPressureTokens: number): void {
  const { host, input, loopCtx, contextBudget } = pass;
  const attempts = forSubject(RECOVERY_BUDGETS.compaction, loopCtx.output.turnCount);
  const budgetNudge = buildContextBudgetNudge({
    estimatedTokens: compactionPressureTokens,
    budgetTokens: contextBudget,
    lastTier: loopCtx.notes.contextBudgetTier,
    steering: input.modelProfile.steering,
    compactionAvailable: host.recoveryCount(attempts.budgetKey, "submit") < attempts.limit
  });
  if (budgetNudge) {
    loopCtx.notes.setContextBudgetTier(budgetNudge.tier);
    host.setRunControl("context-budget", budgetNudge.message);
  }
}

/**
 * Sized against the window the server actually loaded, not against what the
 * architecture supports — the prompt half of the envelope has always honoured
 * the user's setting, and the completion half must agree with it.
 */
function completionBudgetFor(
  host: AssembleContextBudgetHost,
  input: AssembleContextBudgetInput,
  desiredMaxTokens: number,
  promptTokens: number
): number {
  return resolveCompletionBudget({
    desiredMaxTokens,
    modelProfile: input.modelProfile,
    promptTokens,
    servedContextTokens: host.owner.getServedContextTokens?.(input.role, input.selectedModel),
    modelId: input.selectedModel
  });
}

function buildWireTarget(
  host: AssembleContextBudgetHost,
  input: AssembleContextBudgetInput
): ProviderPayloadTarget {
  const { role, selectedModel, modelProfile } = input;
  const contextGateway = host.gatewayForRole?.(role) ?? host.gateway;
  const endpointUrl = gatewayEndpointUrl(contextGateway);
  const contextProvider = contextGateway.getProviderIdentity?.();
  const servingIdentity = servingIdentityOf(contextGateway, selectedModel);
  return {
    baseUrl: endpointUrl ?? "http://127.0.0.1",
    ...(contextProvider ? { provider: contextProvider } : {}),
    systemPlacement: resolveEffectiveSystemPlacement(
      selectedModel,
      modelProfile.systemPlacement,
      servingIdentity
    )
  };
}

export function renderTransportMeasurement(
  host: AssembleContextBudgetHost,
  input: AssembleContextBudgetInput,
  wireTarget: ProviderPayloadTarget,
  messages: ProviderMessage[],
  maxTokens: number
): TransportMeasurement {
  const reasoningEffort = sessionReasoningEffortOf(host, input);
  return renderProviderBudgetRequest({
    model: input.selectedModel,
    messages,
    ...(input.toolSpecs ? { toolSpecs: input.toolSpecs } : {}),
    enableThinking: input.sessionTemplateThinking,
    ...(reasoningEffort ? { reasoningEffort } : {}),
    maxTokens,
    target: wireTarget
  });
}

/** The larger of the estimate and the provider-reported floor for this history. */
function preflightPressureOf(
  host: Pick<AssembleContextBudgetHost, "history">,
  estimatedPromptTokens: number,
  compactedThisAssemble: boolean
): number {
  return resolvePreflightPressureTokens({
    estimatedPromptTokens,
    compactedThisAssemble,
    withProviderFloor: (estimate) => host.history.resolveCompactionPressureTokens(estimate)
  });
}

/** The forced pre-send compaction after the tails, then the rebuilt request. */
async function preflightCompactAfterTails(
  pass: BudgetPass,
  state: BudgetState,
  desiredMaxTokens: number,
  wireTarget: ProviderPayloadTarget,
  preflightPressureTokens: number
): Promise<void> {
  const { host, input, loopCtx, contextBudget, bridgeTurn, estimator } = pass;
  try {
    const compaction = await compactBeforeSend(host, {
      role: input.role,
      turn: loopCtx.output.turnCount,
      contextBudget,
      pressureTokens: preflightPressureTokens,
      estimatedPromptTokens: state.estimatedPromptTokens,
      bridgeTurn,
      roomLeft: async (rewrote) =>
        hasUsefulCompletionRoom(
          completionBudgetFor(
            host,
            input,
            desiredMaxTokens,
            preflightPressureOf(
              host,
              estimator.calibrated(await host.history.buildRequestMessages(host.systemPrompt)),
              state.compactedThisAssemble || rewrote
            )
          )
        )
    });
    if (compaction.attempted) {
      if (compaction.rewrote) state.compactedThisAssemble = true;
      state.historyMessages = appendEphemeralTails(
        host,
        input,
        renderServedRequestView(
          host,
          input,
          host.withRunControls(await host.history.buildRequestMessages(host.systemPrompt))
        )
      );
      state.estimatedPromptTokens = estimator.calibrated(state.historyMessages);
      state.transportMeasurement = renderTransportMeasurement(
        host,
        input,
        wireTarget,
        state.historyMessages,
        state.completionMaxTokens
      );
    }
  } catch (error) {
    // Preflight compaction is best-effort; overflow recovery is the backstop.
    console.warn("[context-budget] preflight compaction failed; overflow recovery remains.", error);
  }
}

/**
 * Tails are appended AFTER the budget compact gate, so the request is
 * re-estimated and, when still over budget, compacted narrower before the
 * provider call; the completion half then fits the request as sent.
 */
async function settleRequestAfterTails(
  pass: BudgetPass,
  state: BudgetState,
  desiredMaxTokens: number,
  wireTarget: ProviderPayloadTarget
): Promise<void> {
  const { host, input, contextBudget, estimator } = pass;
  state.historyMessages = appendEphemeralTails(host, input, state.historyMessages);
  state.transportMeasurement = renderTransportMeasurement(
    host,
    input,
    wireTarget,
    state.historyMessages,
    state.completionMaxTokens
  );
  state.estimatedPromptTokens = estimator.calibrated(state.historyMessages);
  const preflightPressureTokens = preflightPressureOf(
    host,
    state.estimatedPromptTokens,
    state.compactedThisAssemble
  );
  const noCompletionRoom = !hasUsefulCompletionRoom(
    completionBudgetFor(host, input, desiredMaxTokens, preflightPressureTokens)
  );
  if (preflightPressureTokens > contextBudget || noCompletionRoom) {
    await preflightCompactAfterTails(
      pass,
      state,
      desiredMaxTokens,
      wireTarget,
      preflightPressureTokens
    );
  }
  // Never below the last provider-reported prompt (an append-only turn only
  // grows): the calibrated estimate alone can undercount a large prompt by
  // thousands of tokens, and prompt + max_tokens would then overrun the window.
  const finalCompletionMaxTokens = completionBudgetFor(
    host,
    input,
    desiredMaxTokens,
    preflightPressureOf(host, state.estimatedPromptTokens, state.compactedThisAssemble)
  );
  if (finalCompletionMaxTokens !== state.completionMaxTokens) {
    state.completionMaxTokens = finalCompletionMaxTokens;
    state.transportMeasurement = renderTransportMeasurement(
      host,
      input,
      wireTarget,
      state.historyMessages,
      state.completionMaxTokens
    );
  }
}

/** Enforces the live token budget and returns the assembled provider history. */
export async function assembleRequestContextBudget(
  host: AssembleContextBudgetHost,
  tctx: TurnContext,
  input: AssembleContextBudgetInput
): Promise<AssembleContextBudgetResult> {
  const { toolSpecs, modelProfile, selectedModel } = input;
  const renderLivePrefix = servedRequestViewOf(host, input);
  const contextBudget = await resolvePromptBudgetForFixedRequest(host, input, renderLivePrefix);
  tctx.renderLivePrefix = renderLivePrefix;
  const pass: BudgetPass = {
    host,
    input,
    loopCtx: tctx.loopCtx,
    contextBudget,
    bridgeTurn: buildBridgeTurn(host, input, tctx.abortSignal, renderLivePrefix),
    estimator: createPromptEstimator(toolSpecs, selectedModel)
  };
  const progress: CompactionProgress = {
    historyMessages: input.historyMessages,
    estimatedPromptTokens: pass.estimator.calibrated(input.historyMessages),
    compactedThisAssemble: false
  };
  // Safety Buffer compaction must see provider-actual size when the local
  // tokenizer under-counts (common vs llama.cpp). Floor the gate with the
  // last usage.prompt_tokens from this history.
  const compactionPressureTokens = host.history.resolveCompactionPressureTokens(
    progress.estimatedPromptTokens
  );
  applyContextBudgetNudge(pass, compactionPressureTokens);
  if (compactionPressureTokens > contextBudget) {
    await compactOverBudget(pass, progress, compactionPressureTokens);
  }
  const gateway = host.gatewayForRole?.(tctx.role) ?? host.gateway;
  const desiredMaxTokens = resolveDesiredTurnMaxTokens({
    modelProfile,
    serving: {
      provider: gateway.getProviderIdentity?.(),
      endpointUrl: gatewayEndpointUrl(gateway)
    },
    // Chat always offers its fixed tool surface; code only when specs ride.
    offersTools: host.responseMode === "chat" || Boolean(toolSpecs?.length),
    thinking: input.effectiveThinking
  });
  const completionMaxTokens = completionBudgetFor(
    host,
    input,
    desiredMaxTokens,
    progress.estimatedPromptTokens
  );
  const wireTarget = buildWireTarget(host, input);
  const state: BudgetState = {
    ...progress,
    completionMaxTokens,
    transportMeasurement: renderTransportMeasurement(
      host,
      input,
      wireTarget,
      progress.historyMessages,
      completionMaxTokens
    )
  };
  await settleRequestAfterTails(pass, state, desiredMaxTokens, wireTarget);
  const { historyMessages } = state;
  return {
    historyMessages,
    contextBudget,
    completionMaxTokens: state.completionMaxTokens,
    estimatedPromptTokens: state.estimatedPromptTokens,
    rawPromptTokensFor: (specs) => pass.estimator.rawFor(historyMessages, specs),
    promptChars: estimatePromptChars(historyMessages, toolSpecs),
    transportBodyBytes: state.transportMeasurement.components.transportBodyBytes,
    transportComponents: state.transportMeasurement.components
  };
}
