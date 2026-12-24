/**
 * Native Gemini API gateway (`generativelanguage.googleapis.com/v1beta`,
 * `models/{model}:streamGenerateContent?alt=sse`, `x-goog-api-key`).
 * Same `ProviderGateway` contract as the Anthropic gateway: the OpenAI wire
 * shape Mokun uses internally is translated by `gemini-content-wire.ts`;
 * retries go through the one gateway loop in `hosted-transport-policy.ts`;
 * thought signatures round-trip through `provider-continuation.ts`.
 *
 * The OpenAI-compat endpoint (`…/v1beta/openai`) stays on
 * `OpenAICompatibleGateway` for custom providers configured that way.
 */

import type {
  ChatCompletionChunk,
  ChatCompletionRequest,
  ChatCompletionResponse,
  ProviderConfig,
  ProviderModel,
  StreamingTelemetryCallbacks
} from "./openai-provider-types.js";
import type { ProviderGateway } from "../models/provider-types.js";
import { ProviderNetworkError, preparingRequest } from "./openai-error-mapping.js";
import {
  remoteFetchAgent,
  jsonSseMapper,
  requestGatewayJson,
  streamSseRequest
} from "./gateway-request.js";
import {
  applyGatewayConfigPatch,
  gatewayRetryDefaults,
  gatewayRetryOptions,
  requestWithGatewayRetry,
  streamWithGatewayRetry,
  type GatewayRetryOptions
} from "./hosted-transport-policy.js";
import { gatewayServingIdentity } from "./openai-gateway-wire.js";
import { toGeminiContents, toGeminiTools, type GeminiRequest } from "./gemini-content-wire.js";
import { fromGeminiResponse, GeminiStreamParser } from "./gemini-stream-parser.js";
import { buildGeminiThinkingConfig } from "./gemini-thinking-wire.js";
import { geminiHttpError } from "./gemini-transport.js";
import { continuationOrigin, requestReplaysContinuation } from "./provider-continuation.js";
import { observeContinuationReplay } from "./wire-support-evidence.js";
import { parseGeminiModelServingCatalog } from "../models/serving-model-discovery.js";
import { recordServingModelDescriptor } from "../models/serving-model-registry.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { trimTrailing } from "../utils/char-trim.js";

const MAX_MODEL_PAGES = 5; // @provenance cap

/** Native API root for a configured Gemini URL (drops the OpenAI-compat `/openai` suffix). */
export function geminiNativeBaseUrl(baseUrl: string): string {
  return trimTrailing(baseUrl.trim(), "/").replace(/\/openai$/i, "");
}

/** True for a Google AI (Gemini API) URL that is NOT the OpenAI-compat endpoint. */
export function isGeminiNativeBaseUrl(baseUrl: string | undefined): boolean {
  if (!baseUrl) return false;
  try {
    const url = new URL(baseUrl.trim());
    return (
      url.hostname.toLowerCase() === "generativelanguage.googleapis.com" &&
      !/\/openai\/?$/i.test(url.pathname)
    );
  } catch (error) {
    noteSuppressedError("gemini-gateway.isGeminiNativeBaseUrl", error, "probe");
    return false;
  }
}

/** `models/<id>` path segment; tuned models keep their own collection. */
function modelPath(model: string): string {
  const id = model.trim();
  const prefix = ["tunedModels/", "models/"].find((candidate) => id.startsWith(candidate));
  return prefix
    ? `${prefix}${encodeURIComponent(id.slice(prefix.length))}`
    : `models/${encodeURIComponent(id)}`;
}

type GeminiGatewayConfig = Required<
  Omit<ProviderConfig, "circuitBreakerThreshold" | "circuitBreakerWindowMs">
>;

export class GeminiGateway implements ProviderGateway {
  private config: GeminiGatewayConfig;
  private liveCatalog: { ids: readonly string[]; fetchedAt: number } | undefined;

  constructor(config: ProviderConfig) {
    const {
      circuitBreakerThreshold: _threshold,
      circuitBreakerWindowMs: _window,
      ...rest
    } = config;
    this.config = {
      ...rest,
      baseUrl: geminiNativeBaseUrl(config.baseUrl),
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
    return "gemini";
  }

  /**
   * Lists `generateContent` models and records each one's serving descriptor
   * (`inputTokenLimit`, thinking) — the authenticated evidence the context
   * window discovery owner falls back to for this endpoint.
   */
  knownModelCatalog(): { ids: readonly string[]; fetchedAt: number } | undefined {
    return this.liveCatalog;
  }

  async listModels(): Promise<ProviderModel[]> {
    const fetchedAt = Date.now();
    const models: ProviderModel[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < MAX_MODEL_PAGES; page += 1) {
      const query = `pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
      const body = await requestWithGatewayRetry(this.retryOptions(), () =>
        this.fetchJson<{ models?: Array<Record<string, unknown>>; nextPageToken?: string }>(
          "GET",
          `/models?${query}`
        )
      );
      for (const row of body.models ?? []) {
        const methods = Array.isArray(row.supportedGenerationMethods)
          ? row.supportedGenerationMethods
          : [];
        const id = typeof row.name === "string" ? row.name.replace(/^models\//, "") : "";
        if (!id || (methods.length > 0 && !methods.includes("generateContent"))) continue;
        const serving = parseGeminiModelServingCatalog({ models: [row] }, id);
        if (serving) recordServingModelDescriptor(this.config.baseUrl, serving);
        models.push({ id, ownedBy: "google", ...(serving ? { serving } : {}) });
      }
      pageToken = body.nextPageToken || undefined;
      if (!pageToken) break;
    }
    // Only a listing that reached its last page is a complete catalog.
    if (!pageToken) this.liveCatalog = { ids: models.map((model) => model.id), fetchedAt };
    return models;
  }

  async ping(): Promise<boolean> {
    try {
      await this.listModels();
      return true;
    } catch (error) {
      noteSuppressedError("gemini-gateway.ping", error, "probe");
      return false;
    }
  }

  async createChatCompletion(
    request: ChatCompletionRequest,
    abortSignal?: AbortSignal
  ): Promise<ChatCompletionResponse> {
    const body = this.buildBody(request);
    const raw = await requestWithGatewayRetry(this.retryOptions(abortSignal), () =>
      this.fetchJson<Record<string, unknown>>(
        "POST",
        `/${modelPath(request.model)}:generateContent`,
        body,
        abortSignal
      )
    );
    return fromGeminiResponse(raw, request.model, this.origin(request.model));
  }

  /** Passive continuation probe: a replaying request records its outcome. */
  async *streamChatCompletion(
    request: ChatCompletionRequest,
    telemetry?: StreamingTelemetryCallbacks,
    abortSignal?: AbortSignal
  ): AsyncGenerator<ChatCompletionChunk> {
    const body = this.buildBody(request);
    yield* observeContinuationReplay(
      requestReplaysContinuation(request.messages, this.origin(request.model)),
      request.model,
      this.servingIdentity(request.model),
      streamWithGatewayRetry(
        { ...this.retryOptions(abortSignal), ...(telemetry ? { telemetry } : {}) },
        (attemptTelemetry) => this.streamAttempt(request.model, body, attemptTelemetry, abortSignal)
      ),
      abortSignal
    );
  }

  /** The request body (exported shape for tests via `buildGeminiRequest`). */
  buildBody(request: ChatCompletionRequest): GeminiRequest {
    return preparingRequest(() => buildGeminiRequest(request, this.origin(request.model)));
  }

  private origin(model: string): string {
    return continuationOrigin(this.config.baseUrl, model);
  }

  private servingIdentity(model: string) {
    return gatewayServingIdentity(
      { baseUrl: this.config.baseUrl, provider: this.getProviderIdentity() },
      model
    );
  }

  private retryOptions(abortSignal?: AbortSignal): GatewayRetryOptions {
    return gatewayRetryOptions(this.config, abortSignal);
  }

  private headers(): Record<string, string> {
    return {
      "content-type": "application/json",
      ...(this.config.apiKey.trim() ? { "x-goog-api-key": this.config.apiKey } : {})
    };
  }

  /** One connect-and-stream attempt. Retry policy lives in the shared loop. */
  private streamAttempt(
    model: string,
    body: GeminiRequest,
    telemetry?: StreamingTelemetryCallbacks,
    abortSignal?: AbortSignal
  ): AsyncGenerator<ChatCompletionChunk> {
    const payload = preparingRequest(() => JSON.stringify(body));
    const parser = new GeminiStreamParser(this.origin(model), telemetry);
    return streamSseRequest({
      url: `${this.config.baseUrl}/${modelPath(model)}:streamGenerateContent?alt=sse`,
      headers: this.headers(),
      body: payload,
      signal: abortSignal,
      dispatcher: remoteFetchAgent(),
      baseUrl: this.config.baseUrl,
      connectTimeoutMs: this.config.requestTimeoutMs,
      idleTimeoutMs: () => this.config.streamIdleTimeoutMs,
      stallLabel: "Gemini",
      emptyBodyMessage: "Empty body from Gemini",
      httpError: (status, bodyText, headers) => geminiHttpError(status, bodyText, payload, headers),
      mapper: jsonSseMapper("provider.gemini-event", {
        record: (chunk) => parser.feed(chunk),
        finish: () => {
          if (!parser.messageFinished) {
            throw new ProviderNetworkError(
              "Gemini stream connection lost before the response finished"
            );
          }
          return parser.end();
        }
      })
    });
  }

  private async fetchJson<T>(
    method: string,
    path: string,
    body?: unknown,
    abortSignal?: AbortSignal
  ): Promise<T> {
    const payload = body === undefined ? undefined : preparingRequest(() => JSON.stringify(body));
    const reply = await requestGatewayJson<T>({
      url: `${this.config.baseUrl}${path}`,
      init: { method, headers: this.headers(), ...(payload ? { body: payload } : {}) },
      signal: abortSignal,
      timeoutMs: this.config.requestTimeoutMs,
      baseUrl: this.config.baseUrl,
      dispatcher: remoteFetchAgent(),
      httpError: (status, bodyText, headers) => geminiHttpError(status, bodyText, payload, headers)
    });
    return reply.body as T;
  }
}

/** Mokun's OpenAI-shaped request → Gemini `generateContent` body. */
export function buildGeminiRequest(request: ChatCompletionRequest, origin: string): GeminiRequest {
  const { systemInstruction, contents } = toGeminiContents(request.messages, { origin });
  const body: GeminiRequest = { contents };
  if (systemInstruction) body.systemInstruction = systemInstruction;
  const tools = toGeminiTools(request.tools);
  if (tools) {
    body.tools = tools;
    const mode =
      request.tool_choice === "none" ? "NONE" : request.tool_choice === "required" ? "ANY" : "AUTO";
    body.toolConfig = { functionCallingConfig: { mode } };
  }
  const generationConfig: NonNullable<GeminiRequest["generationConfig"]> = {};
  if (request.max_tokens !== undefined) generationConfig.maxOutputTokens = request.max_tokens;
  if (request.temperature !== undefined) generationConfig.temperature = request.temperature;
  if (request.top_p !== undefined) generationConfig.topP = request.top_p;
  const thinkingConfig = buildGeminiThinkingConfig({
    modelId: request.model,
    ...(request.enable_thinking !== undefined ? { enableThinking: request.enable_thinking } : {}),
    ...(request.reasoning_effort ? { reasoningEffort: request.reasoning_effort } : {}),
    ...(request.thinking_budget !== undefined ? { thinkingBudget: request.thinking_budget } : {})
  });
  if (thinkingConfig) generationConfig.thinkingConfig = thinkingConfig;
  if (Object.keys(generationConfig).length) body.generationConfig = generationConfig;
  return body;
}
