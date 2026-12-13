/**
 * The ChatGPT plan as a provider gateway: the OpenAI-compatible gateway (retry,
 * circuit, Responses mapping) sending the session's access token. The route
 * only streams, so a non-streaming call collects the stream.
 */

import { providerAbortError } from "../openai-error-mapping.js";
import type { OpenAICompatibleGateway } from "../openai-compatible-gateway.js";
import type {
  ChatCompletionChunk,
  ChatCompletionRequest,
  ChatCompletionResponse,
  ProviderToolCall,
  StreamingTelemetryCallbacks
} from "../openai-provider-types.js";
import type {
  KnownModelCatalog,
  ModelCatalogSeed,
  ProviderConfig,
  ProviderGateway,
  ProviderModel
} from "../provider-types.js";
import { CHATGPT_PLAN_PROVIDER_ID } from "./chatgpt-plan-protocol.js";
import type { ChatgptPlanSession } from "./chatgpt-plan-session.js";

const statusOf = (error: unknown): number | undefined =>
  (error as { status?: unknown } | null)?.status === 401 ? 401 : undefined;

/** One response out of a finished chunk stream (content, tool calls, finish reason, usage). */
export async function collectChatCompletion(
  chunks: AsyncIterable<ChatCompletionChunk>,
  fallbackModel: string
): Promise<ChatCompletionResponse> {
  let id = "";
  let model = fallbackModel;
  let content = "";
  let reasoning = "";
  let finishReason: string | undefined;
  let usage: ChatCompletionResponse["usage"];
  const calls = new Map<number, ProviderToolCall>();
  const continuation: NonNullable<
    ChatCompletionResponse["choices"][number]["message"]["continuation"]
  > = [];
  for await (const chunk of chunks) {
    id ||= chunk.id ?? "";
    model = chunk.model ?? model;
    if (chunk.usage) usage = chunk.usage as ChatCompletionResponse["usage"];
    const choice = chunk.choices[0];
    if (!choice) continue;
    content += choice.delta?.content ?? "";
    reasoning += choice.delta?.reasoning_content ?? "";
    continuation.push(...(choice.delta?.continuation ?? []));
    for (const part of choice.delta?.tool_calls ?? []) {
      const call = calls.get(part.index ?? 0) ?? {
        id: "",
        type: "function" as const,
        function: { name: "", arguments: "" }
      };
      call.id ||= part.id ?? "";
      call.function.name += part.function?.name ?? "";
      call.function.arguments += part.function?.arguments ?? "";
      calls.set(part.index ?? 0, call);
    }
    finishReason = choice.finish_reason ?? finishReason;
  }
  const toolCalls = [...calls.entries()].sort(([a], [b]) => a - b).map(([, call]) => call);
  return {
    id,
    model,
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: content || null,
          ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
          ...(reasoning ? { reasoning_content: reasoning } : {}),
          ...(continuation.length ? { continuation } : {})
        },
        ...(finishReason ? { finish_reason: finishReason } : {})
      }
    ],
    ...(usage ? { usage } : {})
  };
}

export class ChatgptPlanGateway implements ProviderGateway {
  constructor(
    private readonly inner: OpenAICompatibleGateway,
    private readonly session: ChatgptPlanSession
  ) {}

  private async bearer(): Promise<string> {
    const token = await this.session.accessToken();
    this.inner.setApiKey(token);
    return token;
  }

  async listModels(forceRefresh?: boolean): Promise<ProviderModel[]> {
    await this.bearer();
    return this.inner.listModels(forceRefresh);
  }

  async createChatCompletion(
    request: ChatCompletionRequest,
    abortSignal?: AbortSignal
  ): Promise<ChatCompletionResponse> {
    if (abortSignal?.aborted) throw providerAbortError();
    const response = await collectChatCompletion(
      this.streamChatCompletion(request, undefined, abortSignal),
      request.model
    );
    // A stream cut by the caller ends quietly; what it gathered is a fragment, not an answer.
    if (abortSignal?.aborted) throw providerAbortError();
    return response;
  }

  /** One retry with a renewed token when the host rejects the first one before any output. */
  async *streamChatCompletion(
    request: ChatCompletionRequest,
    telemetry?: StreamingTelemetryCallbacks,
    abortSignal?: AbortSignal
  ): AsyncGenerator<ChatCompletionChunk> {
    let token = await this.bearer();
    for (let attempt = 0; ; attempt += 1) {
      let started = false;
      try {
        for await (const chunk of this.inner.streamChatCompletion(
          request,
          telemetry,
          abortSignal
        )) {
          started = true;
          yield chunk;
        }
        return;
      } catch (error) {
        if (started || attempt > 0 || statusOf(error) !== 401) throw error;
        token = await this.session.renewAfterRejection(token);
        this.inner.setApiKey(token);
      }
    }
  }

  async ping(): Promise<boolean> {
    return (await this.session.status()).state === "signed_in";
  }

  updateConfig(
    patch: Partial<Pick<ProviderConfig, "requestTimeoutMs" | "maxRetries" | "streamIdleTimeoutMs">>
  ): void {
    this.inner.updateConfig(patch);
  }

  getEndpointUrl(): string {
    return this.inner.getEndpointUrl();
  }

  getProviderIdentity(): string {
    return CHATGPT_PLAN_PROVIDER_ID;
  }

  knownModelCatalog(): KnownModelCatalog | undefined {
    return this.inner.knownModelCatalog();
  }

  seedModelCatalog(seed: ModelCatalogSeed): void {
    this.inner.seedModelCatalog(seed);
  }

  modelListFailure(): string | undefined {
    return this.inner.modelListFailure();
  }

  modelListFailureStatus(): number | undefined {
    return this.inner.modelListFailureStatus();
  }

  getProbeHeaders(): Record<string, string> {
    const token = this.session.peekAccessToken();
    return token ? { authorization: `Bearer ${token}` } : {};
  }
}
