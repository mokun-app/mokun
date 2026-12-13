/**
 * Anthropic Messages API gateway.
 * Implements the same ProviderGateway interface as OpenAICompatibleGateway,
 * translating between the OpenAI wire format the rest of Mokun uses and
 * Anthropic's /v1/messages API.
 */

import type {
  ProviderConfig,
  ProviderModel,
  ChatCompletionRequest,
  ChatCompletionResponse,
  ChatCompletionChunk,
  StreamingTelemetryCallbacks
} from "./openai-compatible-gateway.js";
import type { ProviderHttpError, ProviderSystemPlacement } from "./openai-provider-types.js";
import type { KnownModelCatalog, ProviderGateway } from "./provider-types.js";
import { ProviderNetworkError } from "./openai-compatible-gateway.js";
import { anthropicHttpError } from "./anthropic-transport.js";
import { AnthropicStreamParser } from "./anthropic-stream-parser.js";
import {
  applyGatewayConfigPatch,
  gatewayRetryDefaults,
  gatewayRetryOptions,
  requestWithGatewayRetry,
  streamWithGatewayRetry,
  type GatewayRetryOptions
} from "./hosted-transport-policy.js";
import { gatewayServingIdentity } from "./openai-gateway-wire.js";
import { ProviderRequestLayoutError, preparingRequest } from "./openai-error-mapping.js";
import {
  remoteFetchAgent,
  jsonSseMapper,
  requestGatewayJson,
  streamSseRequest
} from "./gateway-request.js";
import { validateProviderRequest } from "./openai-request-validate.js";
import {
  ANTHROPIC_THINKING_BINDING_BETA,
  buildAnthropicThinking,
  resolveAnthropicThinkingContract
} from "./anthropic-thinking-wire.js";
import {
  applyPromptCaching,
  fromAnthropicResponse,
  toAnthropicMessages,
  toAnthropicTools,
  type AnthropicRequest
} from "./anthropic-content-wire.js";
import {
  continuationOrigin,
  requestReplaysContinuation,
  stampContinuationOrigin
} from "./provider-continuation.js";
import { observeContinuationReplay } from "./wire-support-evidence.js";
import { resolveEffectiveSystemPlacement } from "../models/system-placement-capability.js";
import { recordServingModelDescriptor } from "../models/serving-model-registry.js";
import { parseAnthropicModelServingCatalog } from "../models/serving-model-discovery.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

const ANTHROPIC_VERSION = "2023-06-01";
const MAX_MODEL_PAGES = 5; // @provenance cap

/** Current models, offered only when the live listing cannot be reached. */
const FALLBACK_MODELS = [
  "claude-fable-5-1",
  "claude-opus-5-5",
  "claude-sonnet-5-5",
  "claude-haiku-5-5",
  "claude-opus-5",
  "claude-sonnet-5",
  "claude-fable-5",
  "claude-opus-4-8",
  "claude-opus-4-7",
  "claude-opus-4-6",
  "claude-sonnet-4-6",
  "claude-haiku-4-5"
] as const;

/** One page of `GET /v1/models`; rows are parsed by `parseAnthropicModelServingCatalog`. */
type AnthropicModelPage = {
  data?: Array<Record<string, unknown>>;
  has_more?: boolean;
  last_id?: string | null;
};

// ── AnthropicGateway ──────────────────────────────────────────────────────────

/** The OpenAI gateway's circuit breaker has no Anthropic counterpart; its fields are not read here. */
type AnthropicGatewayConfig = Required<
  Omit<ProviderConfig, "circuitBreakerThreshold" | "circuitBreakerWindowMs">
>;

export class AnthropicGateway implements ProviderGateway {
  private config: AnthropicGatewayConfig;
  private liveCatalog: KnownModelCatalog | undefined;
  private lastModelListFailure: string | undefined;
  private lastModelListStatus: number | undefined;

  constructor(config: ProviderConfig) {
    const {
      circuitBreakerThreshold: _threshold,
      circuitBreakerWindowMs: _window,
      ...rest
    } = config;
    this.config = {
      ...rest,
      ...gatewayRetryDefaults(config),
      streamIdleTimeoutMs: config.streamIdleTimeoutMs ?? config.requestTimeoutMs
    };
  }

  updateConfig(
    patch: Partial<Pick<ProviderConfig, "requestTimeoutMs" | "maxRetries" | "streamIdleTimeoutMs">>
  ): void {
    applyGatewayConfigPatch(this.config, patch);
  }

  getEndpointUrl(): string {
    return this.config.baseUrl;
  }

  getProviderIdentity(): string {
    return "anthropic";
  }

  private streamIdleTimeoutMs(): number {
    return this.config.streamIdleTimeoutMs;
  }

  knownModelCatalog(): KnownModelCatalog | undefined {
    return this.liveCatalog;
  }

  modelListFailure(): string | undefined {
    return this.lastModelListFailure;
  }

  modelListFailureStatus(): number | undefined {
    return this.lastModelListFailure === undefined ? undefined : this.lastModelListStatus;
  }

  /**
   * Lists the account's models and records each one's serving descriptor
   * (`max_input_tokens`, vision, thinking) — the authenticated evidence the
   * context window discovery owner falls back to for this endpoint. The
   * static list serves the picker when the listing fails, but it is never
   * stamped as a live catalog: the failure stays readable through
   * {@link modelListFailure}.
   */
  async listModels(): Promise<ProviderModel[]> {
    const fetchedAt = Date.now();
    try {
      const models: ProviderModel[] = [];
      let afterId: string | undefined;
      for (let page = 0; page < MAX_MODEL_PAGES; page += 1) {
        const query = `limit=1000${afterId ? `&after_id=${encodeURIComponent(afterId)}` : ""}`;
        const body = await requestWithGatewayRetry(this.retryOptions(), () =>
          this.fetchJson<AnthropicModelPage>("GET", `/v1/models?${query}`)
        );
        for (const row of body.data ?? []) {
          const id = typeof row.id === "string" ? row.id : "";
          if (!id) continue;
          const serving = parseAnthropicModelServingCatalog({ data: [row] }, id);
          if (serving) recordServingModelDescriptor(this.config.baseUrl, serving);
          models.push({ id, ownedBy: "anthropic", ...(serving ? { serving } : {}) });
        }
        afterId = body.has_more && typeof body.last_id === "string" ? body.last_id : undefined;
        if (!afterId) break;
      }
      if (models.length === 0) throw new Error("GET /v1/models listed no models");
      // Only a listing that reached its last page is a complete catalog.
      if (afterId) {
        this.lastModelListFailure = `GET /v1/models has more than ${MAX_MODEL_PAGES} pages`;
        // Every page answered: the endpoint is reachable, only the catalog is incomplete.
        this.lastModelListStatus = 200;
        return models;
      }
      this.liveCatalog = { ids: models.map((model) => model.id), fetchedAt };
      this.lastModelListFailure = undefined;
      this.lastModelListStatus = undefined;
      return models;
    } catch (error) {
      this.lastModelListFailure = unknownErrorMessage(error);
      this.lastModelListStatus = (error as ProviderHttpError | null)?.status;
      console.warn(
        `[provider] anthropic model listing failed, offering the fallback list: ${this.lastModelListFailure}`
      );
      return FALLBACK_MODELS.map((id) => ({ id }));
    }
  }

  /**
   * Reachable and not turned away: the listing answered, or failed with an
   * HTTP status other than 401/403. A proxy without `/v1/models` (404) still
   * serves messages; a failure with no status never reached the endpoint.
   */
  async ping(): Promise<boolean> {
    await this.listModels();
    if (this.lastModelListFailure === undefined) return true;
    const status = this.lastModelListStatus;
    return status !== undefined && status !== 401 && status !== 403;
  }

  async createChatCompletion(
    request: ChatCompletionRequest,
    abortSignal?: AbortSignal
  ): Promise<ChatCompletionResponse> {
    const body = this.prepareBody(request, false);
    const raw = await requestWithGatewayRetry(this.retryOptions(abortSignal), () =>
      this.fetchJson<Record<string, unknown>>(
        "POST",
        "/v1/messages",
        body,
        this.headers(body),
        abortSignal
      )
    );
    const parsed = fromAnthropicResponse(raw, request.model);
    const message = parsed.choices[0]?.message;
    const stamped = stampContinuationOrigin(
      message?.continuation,
      continuationOrigin(this.config.baseUrl, request.model)
    );
    if (message && stamped) message.continuation = stamped;
    return parsed;
  }

  /** Passive continuation probe: a replaying request records its outcome. */
  async *streamChatCompletion(
    request: ChatCompletionRequest,
    telemetry?: StreamingTelemetryCallbacks,
    abortSignal?: AbortSignal
  ): AsyncGenerator<ChatCompletionChunk> {
    yield* observeContinuationReplay(
      requestReplaysContinuation(
        request.messages,
        continuationOrigin(this.config.baseUrl, request.model)
      ),
      request.model,
      this.servingIdentity(request.model),
      this.streamMessages(request, telemetry, abortSignal),
      abortSignal
    );
  }

  /**
   * Retry transient failures (network, 429/529 with Retry-After, 5xx) only
   * BEFORE the first chunk reached the caller — after that, replaying would
   * duplicate output and the orchestrator's turn recovery owns the failure.
   */
  private async *streamMessages(
    request: ChatCompletionRequest,
    telemetry?: StreamingTelemetryCallbacks,
    abortSignal?: AbortSignal
  ): AsyncGenerator<ChatCompletionChunk> {
    const body = this.prepareBody(request, true);
    yield* streamWithGatewayRetry(
      { ...this.retryOptions(abortSignal), ...(telemetry ? { telemetry } : {}) },
      (attemptTelemetry) => this.streamMessagesAttempt(request, body, attemptTelemetry, abortSignal)
    );
  }

  /** The shared gateway retry loop (`hosted-transport-policy.ts`). */
  private retryOptions(abortSignal?: AbortSignal): GatewayRetryOptions {
    return gatewayRetryOptions(this.config, abortSignal);
  }

  /** One connect-and-stream attempt. Retry policy lives in {@link streamMessages}. */
  private streamMessagesAttempt(
    request: ChatCompletionRequest,
    body: AnthropicRequest,
    telemetry?: StreamingTelemetryCallbacks,
    abortSignal?: AbortSignal
  ): AsyncGenerator<ChatCompletionChunk> {
    const serialized = preparingRequest(() => JSON.stringify(body));
    const parser = new AnthropicStreamParser(
      request.model,
      continuationOrigin(this.config.baseUrl, request.model),
      telemetry
    );
    return streamSseRequest({
      url: `${this.config.baseUrl}/v1/messages`,
      headers: this.headers(body),
      body: serialized,
      signal: abortSignal,
      dispatcher: remoteFetchAgent(),
      baseUrl: this.config.baseUrl,
      connectTimeoutMs: this.config.requestTimeoutMs,
      idleTimeoutMs: () => this.streamIdleTimeoutMs(),
      stallLabel: "Anthropic",
      emptyBodyMessage: "Empty body from Anthropic",
      httpError: (status, bodyText, headers) =>
        anthropicHttpError("Anthropic request", status, bodyText, serialized, headers),
      mapper: jsonSseMapper("provider.anthropic-event", {
        record: (event) => parser.feed(event),
        // A body that ends before `message_delta` / `message_stop` is a dropped
        // connection, not a finished answer — surface it so turn recovery can retry.
        finish: () => {
          if (!parser.messageFinished) {
            throw new ProviderNetworkError(
              "Anthropic stream connection lost before the message finished"
            );
          }
          return [];
        }
      })
    });
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private headers(body?: AnthropicRequest): Record<string, string> {
    return {
      "content-type": "application/json",
      ...(this.config.apiKey.trim() ? { "x-api-key": this.config.apiKey } : {}),
      "anthropic-version": ANTHROPIC_VERSION,
      ...(body?.thinking?.block_binding
        ? { "anthropic-beta": ANTHROPIC_THINKING_BINDING_BETA }
        : {})
    };
  }

  /** The validated request body; a local throw before anything is sent is a request-preparation failure. */
  private prepareBody(request: ChatCompletionRequest, stream: boolean): AnthropicRequest {
    return preparingRequest(() => {
      const body = this.buildBody(request, stream);
      this.validateBody(body, request.model);
      return body;
    });
  }

  private buildBody(request: ChatCompletionRequest, stream: boolean): AnthropicRequest {
    const contract = resolveAnthropicThinkingContract(request.model);
    const parsed = toAnthropicMessages(request.messages, {
      origin: continuationOrigin(this.config.baseUrl, request.model),
      systemPlacement: this.systemPlacement(request.model, contract.systemPlacement),
      acceptsAssistantPrefill: contract.acceptsAssistantPrefill
    });
    const tools = toAnthropicTools(request.tools);
    const maxTokens = request.max_tokens ?? 8192;

    const body: AnthropicRequest = {
      model: request.model,
      max_tokens: maxTokens,
      messages: parsed.messages
    };
    if (parsed.system) body.system = parsed.system;
    if (tools?.length) {
      body.tools = tools;
      if (request.tool_choice === "none") {
        body.tool_choice = { type: "none" };
      } else if (request.tool_choice === "required" && !contract.forbidForcedTools) {
        // Anthropic's forced-tool equivalent — "auto" would drop recovery/forced-tool turns.
        body.tool_choice = { type: "any" };
      } else {
        body.tool_choice = { type: "auto" };
      }
    }
    if (request.temperature !== undefined && !contract.omitSampling) {
      body.temperature = request.temperature;
    }
    if (stream) body.stream = true;
    const thinking = buildAnthropicThinking({
      modelId: request.model,
      maxTokens,
      ...(request.enable_thinking !== undefined ? { enableThinking: request.enable_thinking } : {}),
      ...(request.thinking_budget !== undefined ? { thinkingBudget: request.thinking_budget } : {}),
      ...(request.reasoning_effort ? { reasoningEffort: request.reasoning_effort } : {})
    });
    if (thinking.thinking) body.thinking = thinking.thinking;
    if (thinking.output_config) body.output_config = thinking.output_config;
    // Always: Anthropic caches nothing without breakpoints, and every Mokun
    // turn re-sends the same tools + system + history prefix.
    applyPromptCaching(body);
    return body;
  }

  /** Catalog seed, escalated to `leading_only` once the endpoint rejects a system row. */
  private systemPlacement(
    model: string,
    preferred: ProviderSystemPlacement
  ): ProviderSystemPlacement {
    return resolveEffectiveSystemPlacement(model, preferred, this.servingIdentity(model));
  }

  private servingIdentity(model: string) {
    return gatewayServingIdentity(
      { baseUrl: this.config.baseUrl, provider: this.getProviderIdentity() },
      model
    );
  }

  private validateBody(body: AnthropicRequest, model: string): void {
    const issues = validateProviderRequest(body, {
      wire: "anthropic_messages",
      provider: "anthropic",
      model,
      systemPlacement: this.systemPlacement(
        model,
        resolveAnthropicThinkingContract(model).systemPlacement
      )
    });
    if (issues.length > 0) throw new ProviderRequestLayoutError(issues);
  }

  private async fetchJson<T>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = this.headers(),
    abortSignal?: AbortSignal
  ): Promise<T> {
    const payload = body ? preparingRequest(() => JSON.stringify(body)) : undefined;
    const reply = await requestGatewayJson<T>({
      url: `${this.config.baseUrl}${path}`,
      init: { method, headers, ...(payload ? { body: payload } : {}) },
      signal: abortSignal,
      timeoutMs: this.config.requestTimeoutMs,
      baseUrl: this.config.baseUrl,
      dispatcher: remoteFetchAgent(),
      httpError: (status, bodyText, responseHeaders) =>
        anthropicHttpError(
          `Anthropic ${method} ${path}`,
          status,
          bodyText,
          payload,
          responseHeaders
        )
    });
    return reply.body as T;
  }
}
