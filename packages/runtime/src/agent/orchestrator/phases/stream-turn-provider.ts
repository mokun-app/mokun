/**
 * Provider streaming call. A failed call goes to the recovery ladder in
 * `stream-turn-provider-recovery.ts`.
 */

import { buildProviderReasoningExtensions } from "../../../models/open-model-family-policy.js";
import { STRUCTURED_TOOL_ENVELOPE_RESPONSE_FORMAT } from "../../turn/tool-call/structured-tool-mode.js";
import type { StreamTurnOutcome, OrchestratorHost, TurnContext } from "./types.js";
import { completeStoppedStream } from "./abort-summary.js";
import {
  recoverFromProviderError,
  type ProviderRecoveryHost,
  type ProviderTraceFacts
} from "./stream-turn-provider-recovery.js";
import {
  gatewayEndpointUrl,
  servedReasoningCapability,
  servingIdentityOf
} from "../../../models/serving-model-registry.js";
import { resolveSessionReasoningEffort } from "../../thinking-mode-config.js";
import { resolveEffectiveVisionSupport } from "../../../models/vision-serving-capability.js";
import { withEstimatedCost } from "../../../models/usage-cost-estimate.js";
import { chatCacheKey } from "../../../provider/host-cache-policy.js";
import { providerFailureRowPhrase } from "../../../provider/provider-errors.js";
import { renderBasePhrase } from "../../../display-catalog/render-phrase.js";
import type { ChatCompletionChunk } from "../../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../../models/provider-types.js";
import type { ServingCapabilityIdentity } from "../../../models/request-context-identity.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";
import type { ProviderUsageReport } from "../../../contracts/provider-usage.js";
import { recordLiveTurnSurface } from "../orchestrator-facade-helpers.js";

export type StreamProviderHost = ProviderRecoveryHost &
  Pick<
    OrchestratorHost,
    "history" | "promptStability" | "reasoningEffort" | "sessionId" | "toolSurface"
  > &
  SubmitInputHost<"reasoningDisableEffort" | "thinkingDemotedThisSubmit">;

/** What the serving gateway reports about this request, resolved once per turn. */
interface ServingFacts {
  gateway: ProviderGateway;
  provider: string | undefined;
  endpoint: string | undefined;
  identity: ServingCapabilityIdentity | undefined;
  /** Session-constant reasoning effort: the user's thinking setting, never this turn's. */
  reasoningEffort: ReturnType<typeof resolveSessionReasoningEffort>;
}

function resolveServingFacts(
  host: Pick<OrchestratorHost, "gateway" | "gatewayForRole" | "reasoningEffort"> &
    SubmitInputHost<"reasoningDisableEffort" | "thinkingDemotedThisSubmit">,
  tctx: TurnContext
): ServingFacts {
  const { role, selectedModel, sessionTemplateThinking } = tctx;
  const gateway = host.gatewayForRole?.(role) ?? host.gateway;
  const provider = gateway.getProviderIdentity?.();
  // Session-constant: the user's thinking setting, never this turn's effective
  // thinking — current llama.cpp renders it into the chat template head.
  const reasoningEffort = resolveSessionReasoningEffort({
    thinkingDemoted: host.submitInput.thinkingDemotedThisSubmit,
    templateThinking: sessionTemplateThinking,
    reasoningEffort: host.reasoningEffort,
    disableEffort: host.submitInput.reasoningDisableEffort
  });
  const endpoint = gatewayEndpointUrl(gateway);
  const identity = servingIdentityOf(gateway, selectedModel);
  return { gateway, provider, endpoint, identity, reasoningEffort };
}

function pricedUsage(
  usage: ProviderUsageReport,
  model: string,
  serving: Pick<ServingFacts, "provider" | "endpoint">
): ProviderUsageReport {
  return withEstimatedCost(usage, {
    model,
    ...(serving.provider ? { provider: serving.provider } : {}),
    ...(serving.endpoint ? { endpointUrl: serving.endpoint } : {})
  });
}

/** Trace facts for this request (OTel provider span / usage metrics read them). */
function providerTraceFacts(
  tctx: TurnContext,
  serving: ServingFacts,
  providerStartedAt: number
): ProviderTraceFacts {
  const usage = pricedUsage(tctx.lastProviderUsage ?? {}, tctx.selectedModel, serving);
  return {
    model: tctx.selectedModel,
    durationMs: Math.max(0, Date.now() - providerStartedAt),
    ...(Object.keys(usage).length > 0 ? { usage } : {})
  };
}

/**
 * The exact bytes the server is about to cache. Recorded before the call so a
 * side call fired during this turn's tool execution can append to it instead
 * of prefilling a prompt family of its own.
 */
function recordRequestSurface(
  host: Pick<OrchestratorHost, "history" | "promptStability" | "sessionId" | "toolSurface">,
  tctx: TurnContext,
  serving: ServingFacts
): void {
  const { selectedModel, requestMessages, sessionTemplateThinking } = tctx;
  const sessionReasoningEffort = serving.reasoningEffort;
  recordLiveTurnSurface(host, {
    modelId: selectedModel,
    livePrefix: requestMessages,
    tools: tctx.toolSpecs,
    enableThinking: sessionTemplateThinking,
    imagesAccepted: resolveEffectiveVisionSupport(
      selectedModel,
      tctx.modelProfile.supportsVision,
      serving.identity
    ),
    ...(tctx.renderLivePrefix ? { renderLivePrefix: tctx.renderLivePrefix } : {}),
    ...(sessionReasoningEffort ? { reasoningEffort: sessionReasoningEffort } : {}),
    ...(tctx.samplingParams ? { sampling: tctx.samplingParams } : {}),
    ...(host.sessionId ? { promptCacheKey: chatCacheKey(host.sessionId) } : {})
  });
  const served = servedReasoningCapability(serving.endpoint, selectedModel);
  const templateKwargs = buildProviderReasoningExtensions({
    modelId: selectedModel,
    modelProfile: tctx.modelProfile,
    enableThinking: sessionTemplateThinking,
    ...(sessionReasoningEffort ? { reasoningEffort: sessionReasoningEffort } : {}),
    ...(served ? { served } : {})
  }).chat_template_kwargs;
  // Top-level reasoning_effort is template input too (llama.cpp passes it to
  // the Jinja template), so the stability observer watches it with the kwargs.
  if (templateKwargs || sessionReasoningEffort) {
    host.promptStability.observe(
      "template_kwargs",
      JSON.stringify({
        ...(templateKwargs ?? {}),
        ...(sessionReasoningEffort ? { reasoning_effort: sessionReasoningEffort } : {})
      })
    );
  }
}

type ChatRequest = Parameters<ProviderGateway["streamChatCompletion"]>[0];

function buildChatRequest(
  host: Pick<OrchestratorHost, "sessionId">,
  tctx: TurnContext,
  sessionReasoningEffort: ServingFacts["reasoningEffort"]
): ChatRequest {
  const { toolSpecs } = tctx;
  return {
    model: tctx.selectedModel,
    messages: tctx.requestMessages,
    max_tokens: tctx.completionMaxTokens,
    enable_thinking: tctx.sessionTemplateThinking,
    ...(tctx.samplingParams ?? {}),
    // A fresh local decode seed makes the wider broad/creative row
    // actually explore another path across sessions. The gateway
    // strips this for remote providers with inconsistent support.
    ...(tctx.chatSeed !== undefined ? { seed: tctx.chatSeed } : {}),
    ...(sessionReasoningEffort ? { reasoning_effort: sessionReasoningEffort } : {}),
    // Stable per session: routes turns of one chat to the machine with the
    // warm prefix. Each host's carrier (`host-cache-policy.ts`) decides
    // where it goes; hosts without one never see it.
    ...(host.sessionId ? { prompt_cache_key: chatCacheKey(host.sessionId) } : {}),
    ...(toolSpecs
      ? {
          tools: toolSpecs,
          // Several independent calls per turn (reads, searches) — the
          // executor batches read-only calls in parallel. llama.cpp
          // defaults this to false, which forces one call per turn.
          // Endpoints that reject it learn the omission once
          // (wire-support-evidence).
          parallel_tool_calls: true,
          // Structured mode serves the same tool block (the front of the
          // prompt) and forbids native use; the grammar below carries the
          // calls.
          tool_choice: tctx.structuredToolModeThisTurn
            ? ("none" as const)
            : tctx.forceRequiredToolChoiceThisTurn
              ? ("required" as const)
              : ("auto" as const)
        }
      : {}),
    // Structured fallback: the response is grammar-constrained to the tool
    // envelope. The instruction was appended to history when the mode
    // activated.
    ...(tctx.structuredToolModeThisTurn
      ? { response_format: STRUCTURED_TOOL_ENVELOPE_RESPONSE_FORMAT }
      : {})
  };
}

/** Refreshes are booked like any request of this submit: usage ledger and trace. */
function keepPromptCache(
  host: Pick<StreamProviderHost, "eventEmitter" | "id" | "submitInput" | "traceRecorder">,
  tctx: TurnContext,
  serving: ServingFacts,
  request: ChatRequest
): void {
  const submitId = host.submitInput.traceSubmitId;
  tctx.promptCacheKeeper.keep(serving.gateway, request, ({ usage: reported, ...refresh }) => {
    const usage = reported && pricedUsage(reported, request.model, serving);
    host.traceRecorder?.record({
      type: "prompt_cache_refresh",
      submitId,
      ...refresh,
      ...(usage ? { usage } : {})
    });
    if (!usage) return;
    host.eventEmitter.emit({
      type: "stream_telemetry",
      orchestratorId: host.id,
      usageTurn: { submitId, ...usage }
    });
  });
}

/** A chunk with model output in it (answer, reasoning, a tool call), not only a role, usage or finish. */
export function chunkCarriesOutput(chunk: ChatCompletionChunk): boolean {
  const choice = chunk.choices[0];
  if (!choice) return false;
  if (choice.message) return true;
  return Object.entries(choice.delta ?? {}).some(
    ([key, value]) =>
      key !== "role" &&
      value !== undefined &&
      value !== null &&
      value !== "" &&
      !(Array.isArray(value) && value.length === 0)
  );
}

/**
 * Feeds chunks to the stream handler until it cuts the stream; returns the last
 * finish reason and when the first output arrived.
 */
async function drainProviderStream(
  tctx: TurnContext,
  stream: AsyncIterable<ChatCompletionChunk>
): Promise<{ finishReason?: string; firstOutputAt?: number }> {
  const ctx = tctx.abortSignal;
  let providerFinishReason: string | undefined;
  let firstOutputAt: number | undefined;
  for await (const chunk of stream) {
    if (ctx.aborted) break;
    if (firstOutputAt === undefined && chunkCarriesOutput(chunk)) firstOutputAt = Date.now();
    providerFinishReason = chunk.choices[0]?.finish_reason ?? providerFinishReason;
    const cut = tctx.streamHandler.processChunk(chunk);
    if (cut) break;
  }
  return {
    ...(providerFinishReason ? { finishReason: providerFinishReason } : {}),
    ...(firstOutputAt !== undefined ? { firstOutputAt } : {})
  };
}

/**
 * Streams one provider completion. Returns a control outcome when the turn
 * should stop or retry; `null` when streaming finished and interpretation
 * should continue.
 */
export async function streamProviderTurn(
  host: StreamProviderHost,
  tctx: TurnContext
): Promise<StreamTurnOutcome | null> {
  const ctx = tctx.abortSignal;
  const serving = resolveServingFacts(host, tctx);
  const providerStartedAt = Date.now();
  try {
    host.transitionTurn("streaming", "provider_request");
    recordRequestSurface(host, tctx, serving);
    const request = buildChatRequest(host, tctx, serving.reasoningEffort);
    keepPromptCache(host, tctx, serving, request);
    const stream = serving.gateway.streamChatCompletion(
      request,
      tctx.telemetryCallbacks,
      ctx // propagate user-stop signal to the fetch so LM Studio actually stops
    );
    const { finishReason, firstOutputAt } = await drainProviderStream(tctx, stream);
    host.traceRecorder?.record({
      type: "provider_finish",
      submitId: host.submitInput.traceSubmitId,
      ...(finishReason ? { finishReason } : {}),
      ...(firstOutputAt !== undefined
        ? { firstOutputMs: Math.max(0, firstOutputAt - providerStartedAt) }
        : {}),
      ...providerTraceFacts(tctx, serving, providerStartedAt)
    });
    if (ctx.aborted) {
      return completeStoppedStream(host, tctx);
    }
    tctx.providerPayloadRejectionRetries = 0;
  } catch (error) {
    try {
      return await recoverFromProviderError(
        host,
        tctx,
        error,
        serving.identity,
        providerTraceFacts(tctx, serving, providerStartedAt)
      );
    } catch (failure) {
      // The run ends here: what the user already watched stream stays on screen.
      // In-flight tool rows say why the provider failed; with no code the
      // discard adds no notice beside the error.
      const copy = providerFailureRowPhrase(failure);
      host.discardVisibleAssistantTurn({ text: renderBasePhrase(copy), copy });
      throw failure;
    }
  }

  return null;
}
