/**
 * The provider "Mokun": models on this computer, run by the engine Mokun
 * brings along. Its list is what the folders hold, loaded or not, and each
 * request borrows its model from the engine host before it goes out.
 */

import { probeTemplateReasoning } from "../models/template-reasoning-probe.js";
import { type ServingEvidence } from "../models/serving-model-discovery.js";
import { parseLlamaCppServingProps } from "../models/local-serving-model-discovery.js";
import {
  describeEndpointModelsBy,
  getServingModelDescriptor,
  recordServedReasoningCapability,
  recordServingModelDescriptor
} from "../models/serving-model-registry.js";
import type { OpenAICompatibleGateway } from "./openai-compatible-gateway.js";
import type {
  ChatCompletionChunk,
  ChatCompletionRequest,
  ChatCompletionResponse,
  KnownModelCatalog,
  ProviderConfig,
  ProviderGateway,
  ProviderModel
} from "../models/provider-types.js";
import type { StreamingTelemetryCallbacks } from "./openai-provider-types.js";
import type { InstalledModel } from "../local-engine/model-store.js";
import {
  LOCAL_ENGINE_PROVIDER_ID,
  modelChoices,
  type LocalEngineSettings
} from "../local-engine/local-engine-settings.js";
import {
  projectorFor,
  type BorrowedModel,
  type LocalEngine
} from "../local-engine/local-engine.js";
import { engineRunId } from "../local-engine/engine-process.js";
import { WarmStart, type WarmStartRequest } from "./local-engine-warm-start.js";
import { chatOfCacheKey } from "./host-cache-policy.js";
import { modelTitle } from "../local-engine/model-title.js";

/** Knows what the running engine has read; a gateway is made anew with every change of the settings. */
let warmStart: WarmStart | undefined;

export class LocalEngineGateway implements ProviderGateway {
  private inner: OpenAICompatibleGateway;
  private innerUrl: string;
  private listed: KnownModelCatalog | undefined;
  private lastModels: InstalledModel[] = [];
  private configPatch:
    | Partial<Pick<ProviderConfig, "requestTimeoutMs" | "maxRetries" | "streamIdleTimeoutMs">>
    | undefined;

  constructor(
    private readonly engine: LocalEngine,
    private readonly settings: LocalEngineSettings | undefined,
    private readonly gatewayAt: (baseUrl: string) => OpenAICompatibleGateway
  ) {
    this.innerUrl = engine.baseUrl();
    this.inner = this.gatewayFor(this.innerUrl);
  }

  private gatewayFor(baseUrl: string): OpenAICompatibleGateway {
    describeEndpointModelsBy(baseUrl, (modelId) => this.describe(modelId));
    const gateway = this.gatewayAt(baseUrl);
    if (this.configPatch) gateway.updateConfig?.(this.configPatch);
    return gateway;
  }

  /** The gateway of the address the engine really has: another program may have taken its port. */
  private at(baseUrl: string): OpenAICompatibleGateway {
    if (baseUrl !== this.innerUrl) {
      this.innerUrl = baseUrl;
      this.inner = this.gatewayFor(baseUrl);
      for (const model of this.lastModels) {
        if (!getServingModelDescriptor(this.innerUrl, model.id)) this.record(model);
      }
    }
    return this.inner;
  }

  async listModels(): Promise<ProviderModel[]> {
    const models = await this.engine.models(this.settings);
    this.lastModels = models;
    for (const model of models) {
      // What a model can do is in its file; how long a conversation it holds is worked out when asked.
      if (!getServingModelDescriptor(this.innerUrl, model.id)) this.record(model);
    }
    this.listed = { ids: models.map(({ id }) => id), fetchedAt: Date.now() };
    return models.map(({ id }) => ({ id, ownedBy: LOCAL_ENGINE_PROVIDER_ID }));
  }

  knownModelCatalog(): KnownModelCatalog | undefined {
    return this.listed;
  }

  private async describe(modelId: string): Promise<void> {
    const model = await this.engine.model(modelId, this.settings);
    if (!model) return;
    this.record(model, await this.engine.contextTokens(model, this.settings));
  }

  /** The request with the temperature the user chose for the model. */
  private asChosen(request: ChatCompletionRequest): ChatCompletionRequest {
    const { temperature } = modelChoices(this.settings, request.model);
    return temperature === undefined ? request : { ...request, temperature };
  }

  /** Records what the engine will say about the model once it runs it. */
  private record(model: InstalledModel, contextTokens?: number): void {
    const { chatTemplate } = model.header;
    const choices = modelChoices(this.settings, model.id);
    const descriptor = parseLlamaCppServingProps(
      {
        model_alias: model.id,
        model_path: model.file,
        modalities: { vision: projectorFor(model, choices) !== undefined },
        ...(contextTokens ? { n_ctx: contextTokens } : {}),
        ...(chatTemplate ? { chat_template: chatTemplate } : {})
      },
      model.id
    );
    if (descriptor) {
      const displayName: ServingEvidence<string> = {
        status: "reported",
        source: descriptor.source,
        confidence: "high",
        value: modelTitle(model.repo)
      };
      recordServingModelDescriptor(this.innerUrl, { ...descriptor, displayName });
    }
    const reasoning = chatTemplate ? probeTemplateReasoning(chatTemplate, {}) : undefined;
    if (reasoning) recordServedReasoningCapability(this.innerUrl, model.id, reasoning);
  }

  async createChatCompletion(
    request: ChatCompletionRequest,
    abortSignal?: AbortSignal
  ): Promise<ChatCompletionResponse> {
    const { sessionId } = chatOfCacheKey(request.prompt_cache_key);
    const lease = await this.engine.borrow(request.model, this.settings, abortSignal, sessionId);
    try {
      return await this.at(lease.baseUrl).createChatCompletion(this.asChosen(request), abortSignal);
    } finally {
      lease.release();
    }
  }

  async *streamChatCompletion(
    request: ChatCompletionRequest,
    telemetry?: StreamingTelemetryCallbacks,
    abortSignal?: AbortSignal
  ): AsyncGenerator<ChatCompletionChunk> {
    const { sessionId, side } = chatOfCacheKey(request.prompt_cache_key);
    const lease = await this.engine.borrow(request.model, this.settings, abortSignal, sessionId);
    try {
      const gateway = this.at(lease.baseUrl);
      const chosen = this.asChosen(request);
      if (sessionId && !side) {
        const body = () => gateway.wireBody(chosen);
        await this.warm(lease, { sessionId, body, telemetry, signal: abortSignal });
      }
      yield* gateway.streamChatCompletion(chosen, telemetry, abortSignal);
    } finally {
      lease.release();
    }
  }

  /** Before a chat's first request in this engine: what it and other chats left on disk. */
  private async warm(
    { baseUrl, states: model }: BorrowedModel,
    request: Omit<WarmStartRequest, "engine" | "model">
  ): Promise<void> {
    const { home } = this.engine.client;
    const id = model && engineRunId(home);
    if (!id) return;
    warmStart ??= new WarmStart(this.engine.states());
    await warmStart.before({ ...request, model, engine: { id, baseUrl, apiKey: home.apiKey() } });
  }

  /** The models are files: they are there whether or not an engine runs. */
  ping(): Promise<boolean> {
    return Promise.resolve(this.engine.available(this.settings));
  }

  updateConfig(
    patch: Partial<Pick<ProviderConfig, "requestTimeoutMs" | "maxRetries" | "streamIdleTimeoutMs">>
  ): void {
    this.configPatch = { ...this.configPatch, ...patch };
    this.inner.updateConfig(patch);
  }

  getEndpointUrl(): string {
    return this.innerUrl;
  }

  getProviderIdentity(): string {
    return LOCAL_ENGINE_PROVIDER_ID;
  }

  sendsApiKey(): boolean {
    return false;
  }

  getProbeHeaders(): Record<string, string> {
    return this.inner.getProbeHeaders();
  }
}
