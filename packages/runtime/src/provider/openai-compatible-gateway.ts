import { resolveServingModelRuntimeProfile } from "../models/model-runtime-profile.js";
import {
  getServingModelDescriptor,
  observeServedModel,
  recordObservedServedModel
} from "../models/serving-model-registry.js";
import { LOCAL_ENGINE_PROVIDER_ID } from "../local-engine/local-engine-settings.js";
import { isLoopbackProviderUrl } from "../models/provider-url-utils.js";
import { isProviderHealthFailure } from "./hosted-transport-policy.js";
import {
  applyGatewayConfigPatch,
  gatewayRetryDefaults,
  gatewayRetryOptions,
  requestWithGatewayRetry,
  streamWithGatewayRetry,
  type GatewayRetryOptions
} from "./gateway-retry.js";
import { getLearnedOmittedWireFields, observeContinuationReplay } from "./wire-support-evidence.js";
import { buildNonStreamingToolFallbackChunks } from "./openai-whole-completion.js";
import { parseOpenAiResponsesResponse } from "./openai-responses-response.js";
import {
  captureChatContinuation,
  continuationOrigin,
  requestReplaysContinuation
} from "./provider-continuation.js";
import { GatewayModelCatalog, modelDiscoveryTimeoutMs } from "./openai-model-catalog.js";
import { GatewayWireFallbacks } from "./openai-gateway-fallbacks.js";
import { ProviderCircuitBreaker } from "./provider-circuit-breaker.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { KnownModelCatalog, ModelCatalogSeed } from "../models/provider-types.js";
import { fetchGatewayJson, streamGatewaySse } from "./openai-gateway-http.js";
import {
  chatCompletionFromBody,
  gatewayAuthHeaders,
  gatewayHostHeaders,
  gatewayServingIdentity,
  renderGatewayTransport,
  type GatewayRuntimeConfig,
  type TransportAttempt
} from "./openai-gateway-wire.js";
import type {
  ChatCompletionChunk,
  ChatCompletionRequest,
  ChatCompletionResponse,
  OpenAICompatibleProviderConfig,
  ProviderConfig,
  ProviderModel,
  StreamingTelemetryCallbacks
} from "./openai-provider-types.js";

// External consumers (index.ts, provider-errors.ts, AgentController) import these from here.
export {
  CircuitOpenError,
  ProviderNetworkError,
  ProviderRequestLayoutError
} from "./openai-error-mapping.js";
export {
  type ChatCompletionChunk,
  type ChatCompletionRequest,
  type ChatCompletionResponse,
  type MessageContent,
  type MessageContentImageUrl,
  type MessageContentText,
  type OpenAICompatibleProviderConfig,
  type ProviderConfig,
  type ProviderMessage,
  type ProviderModel,
  type ProviderToolCall,
  type ProviderToolDefinition,
  type ProviderSystemPlacement,
  type StreamingTelemetry,
  type StreamingTelemetryCallbacks
} from "./openai-provider-types.js";

export class OpenAICompatibleGateway {
  private readonly config: GatewayRuntimeConfig;
  private readonly models: GatewayModelCatalog;
  private readonly circuit: ProviderCircuitBreaker;
  private readonly fallbacks: GatewayWireFallbacks;

  constructor(config: OpenAICompatibleProviderConfig, modelTtlMs = 5 * 60 * 1000) {
    this.config = {
      ...config,
      ...(config.provider ? { provider: config.provider } : {}),
      authStyle: config.authStyle ?? "bearer",
      configuredModelIds: (config.configuredModelIds ?? []).filter(Boolean),
      ...gatewayRetryDefaults(config),
      circuitBreakerThreshold: config.circuitBreakerThreshold ?? 5,
      circuitBreakerWindowMs: config.circuitBreakerWindowMs ?? 30_000
    };
    this.models = new GatewayModelCatalog(this.config, () => this.buildAuthHeaders(), modelTtlMs);
    this.circuit = new ProviderCircuitBreaker(
      this.config.circuitBreakerThreshold,
      this.config.circuitBreakerWindowMs
    );
    this.fallbacks = new GatewayWireFallbacks(this.config);
  }

  private hostHeaders(request: ChatCompletionRequest): Record<string, string> {
    return gatewayHostHeaders(this.config, request);
  }

  private buildAuthHeaders(): Record<string, string> {
    return gatewayAuthHeaders(this.config);
  }

  /** Update mutable config fields (timeout, retries) at runtime without recreating the gateway. */
  updateConfig(
    patch: Partial<Pick<ProviderConfig, "requestTimeoutMs" | "maxRetries" | "streamIdleTimeoutMs">>
  ): void {
    applyGatewayConfigPatch(this.config, patch);
  }

  /** Endpoint URL for hosted-transport policy (loopback vs remote). */
  getEndpointUrl(): string {
    return this.config.baseUrl;
  }

  getProviderIdentity(): string {
    return this.config.provider ?? "openai-compatible";
  }

  /** A bearer an OAuth session rotated: the next request, retries included, carries it. */
  setApiKey(apiKey: string): void {
    this.config.apiKey = apiKey;
  }

  getProbeHeaders(): Record<string, string> {
    return this.config.apiKey.trim() ? this.buildAuthHeaders() : {};
  }

  private servingIdentity(modelId: string) {
    return gatewayServingIdentity(this.config, modelId);
  }

  knownModelCatalog(): KnownModelCatalog | undefined {
    return this.models.known();
  }

  seedModelCatalog(seed: ModelCatalogSeed): void {
    this.models.seed(seed);
  }

  modelListFailure(): string | undefined {
    return this.models.failure();
  }

  modelListFailureStatus(): number | undefined {
    return this.models.failureStatus();
  }

  listModels(forceRefresh = false): Promise<ProviderModel[]> {
    return this.models.list(forceRefresh);
  }

  async createChatCompletion(
    request: ChatCompletionRequest,
    abortSignal?: AbortSignal
  ): Promise<ChatCompletionResponse> {
    this.circuit.assertClosed();

    const omittedFields = getLearnedOmittedWireFields(
      request.model,
      this.servingIdentity(request.model)
    );
    // Per call, never on the instance: concurrent chats share this gateway.
    const sent: TransportAttempt = { parseMode: "chat" };
    return requestWithGatewayRetry(
      this.retryOptions(request, false, omittedFields, sent, abortSignal),
      async () => {
        sent.parseMode = "chat";
        const transport = this.renderTransport(request, false, omittedFields);
        sent.parseMode = transport.parseMode;
        const raw = await this.fetchJson<Record<string, unknown>>(
          transport.path,
          {
            method: "POST",
            headers: this.hostHeaders(request),
            body: transport.serialized
          },
          this.config.requestTimeoutMs,
          abortSignal
        );
        this.circuit.clear();
        const response =
          transport.parseMode === "responses"
            ? parseOpenAiResponsesResponse(raw, request.model)
            : chatCompletionFromBody(raw);
        recordObservedServedModel(this.config.baseUrl, request.model, response.model ?? "");
        return response;
      }
    );
  }

  /** The body a streamed request is sent with. */
  wireBody(request: ChatCompletionRequest): string {
    const omitted = getLearnedOmittedWireFields(request.model, this.servingIdentity(request.model));
    return this.renderTransport(request, true, omitted).serialized;
  }

  /** Check whether the provider appears to be reachable. */
  async ping(): Promise<boolean> {
    try {
      await this.fetchJson<{ ok: boolean }>(
        "/healthz",
        { method: "GET" },
        modelDiscoveryTimeoutMs(this.config.baseUrl)
      );
      return true;
    } catch {
      // Fallback: try /models endpoint which is more commonly available.
      try {
        await this.fetchJson<{ data: unknown[] }>(
          "/models",
          { method: "GET" },
          modelDiscoveryTimeoutMs(this.config.baseUrl)
        );
        return true;
      } catch (error) {
        noteSuppressedError("openai-compatible-gateway.ping", error, "probe");
        return false;
      }
    }
  }

  /** Native continuation is captured and stamped in one place (`provider-continuation.ts`). */
  async *streamChatCompletion(
    request: ChatCompletionRequest,
    telemetry?: StreamingTelemetryCallbacks,
    abortSignal?: AbortSignal
  ): AsyncGenerator<ChatCompletionChunk> {
    const origin = continuationOrigin(this.config.baseUrl, request.model);
    yield* observeContinuationReplay(
      requestReplaysContinuation(request.messages, origin),
      request.model,
      this.servingIdentity(request.model),
      captureChatContinuation(
        observeServedModel(
          this.config.baseUrl,
          request.model,
          this.streamChatCompletionChunks(request, telemetry, abortSignal)
        ),
        origin
      ),
      abortSignal
    );
  }

  private async *streamChatCompletionChunks(
    request: ChatCompletionRequest,
    telemetry?: StreamingTelemetryCallbacks,
    abortSignal?: AbortSignal
  ): AsyncGenerator<ChatCompletionChunk> {
    this.circuit.assertClosed();

    // Non-streaming fallback for tool calls on loopback providers only: with
    // stream=true plus tools some local stacks drop the stream before the tool
    // call JSON is emitted. Remote LAN/VPN providers must stay on the streaming
    // path: a non-streaming request sends no bytes until the full tool payload is
    // ready, and VPN/NAT middleboxes drop such idle connections in ~30–120s.
    // `tool_choice: "none"` without a reply grammar (a side call re-serving the
    // tool block) has no call JSON to lose: it streams, so its reader can cut a
    // runaway reply while it is written.
    const mayCarryCall =
      Boolean(request.response_format) ||
      Boolean(request.tools?.length && request.tool_choice !== "none");
    if (mayCarryCall && abortSignal?.aborted !== true) {
      const profile = resolveServingModelRuntimeProfile(
        request.model,
        this.servingIdentity(request.model)
      );
      // The served listing names the server; the provider id only decides before one is observed.
      const useLmStudioStreamingToolEvents =
        (getServingModelDescriptor(this.config.baseUrl, request.model)?.source ??
          this.config.provider) === "lmstudio";
      // Mokun's own engine streams calls whole; streaming shows the text and lets a reader cut a runaway reply.
      const useNonStreamingTools =
        profile.nonStreamingTools &&
        this.config.provider !== LOCAL_ENGINE_PROVIDER_ID &&
        isLoopbackProviderUrl(this.config.baseUrl) &&
        !useLmStudioStreamingToolEvents;
      if (useNonStreamingTools) {
        const response = await this.createChatCompletion(request, abortSignal);
        if (abortSignal?.aborted) {
          return;
        }
        for (const chunk of buildNonStreamingToolFallbackChunks(response, telemetry)) {
          yield chunk;
        }
        return;
      }
    }

    // Transient CONNECTION-phase failures (a 502 `socket hang up`) are retried
    // here, like the non-streaming path. A retry is only safe BEFORE the first
    // chunk reached the caller: once output was delivered, replaying the request
    // would duplicate it, so the orchestrator's turn recovery owns the failure.
    const omittedFields = getLearnedOmittedWireFields(
      request.model,
      this.servingIdentity(request.model)
    );
    const sent: TransportAttempt = { parseMode: "chat" };
    yield* streamWithGatewayRetry(
      {
        ...this.retryOptions(request, true, omittedFields, sent, abortSignal),
        ...(telemetry ? { telemetry } : {})
      },
      (attemptTelemetry) => {
        sent.parseMode = "chat";
        return this.streamChatCompletionAttempt(
          request,
          attemptTelemetry,
          abortSignal,
          omittedFields,
          sent
        );
      }
    );
  }

  /**
   * The shared retry loop (`hosted-transport-policy.ts`) plus this gateway's
   * budget-free wire fallbacks and circuit breaker.
   */
  private retryOptions(
    request: ChatCompletionRequest,
    stream: boolean,
    omittedFields: Set<string>,
    sent: TransportAttempt,
    abortSignal: AbortSignal | undefined
  ): GatewayRetryOptions {
    return {
      ...gatewayRetryOptions(this.config, abortSignal),
      reattemptWithoutBudget: (error) =>
        this.fallbacks.reattempt(error, request, stream, omittedFields, sent),
      onRequestFailed: (error) => {
        if (isProviderHealthFailure(error)) this.circuit.recordFailure();
      }
    };
  }

  /** One connect-and-stream attempt. Retry policy lives in the caller. */
  private async *streamChatCompletionAttempt(
    request: ChatCompletionRequest,
    telemetry: StreamingTelemetryCallbacks | undefined,
    abortSignal: AbortSignal | undefined,
    omittedFields: ReadonlySet<string> = new Set(),
    sent: TransportAttempt = { parseMode: "chat" }
  ): AsyncGenerator<ChatCompletionChunk> {
    const transport = this.renderTransport(request, true, omittedFields);
    sent.parseMode = transport.parseMode;
    yield* streamGatewaySse({
      config: this.config,
      path: transport.path,
      serialized: transport.serialized,
      headers: { ...this.buildAuthHeaders(), ...this.hostHeaders(request) },
      abortSignal,
      telemetry,
      onConnected: () => this.circuit.clear()
    });
  }

  private renderTransport(
    request: ChatCompletionRequest,
    stream: boolean,
    omittedFields: ReadonlySet<string> = new Set()
  ) {
    return renderGatewayTransport(
      this.config,
      this.fallbacks.responsesUnavailable,
      request,
      stream,
      omittedFields
    );
  }

  private fetchJson<T>(
    endpoint: string,
    init: RequestInit,
    timeoutMs: number = this.config.requestTimeoutMs,
    externalSignal?: AbortSignal
  ): Promise<T> {
    return fetchGatewayJson<T>(
      this.config,
      this.buildAuthHeaders(),
      endpoint,
      init,
      timeoutMs,
      externalSignal
    );
  }
}
