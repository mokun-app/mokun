import {
  isMissingOpenAiResponsesEndpoint,
  resolveOpenAiResponsesHostShape
} from "./openai-chat-wire.js";
import {
  tryDropUnsupportedWireParameter,
  tryRenameUnsupportedWireParameter,
  type GatewayRuntimeConfig,
  type TransportAttempt
} from "./openai-gateway-wire.js";
import type { ChatCompletionRequest } from "./openai-provider-types.js";

/**
 * The budget-free wire fallbacks of one gateway: back to Chat Completions when
 * the host has no `/responses`, and a request parameter the host rejects is
 * dropped or renamed once.
 */
export class GatewayWireFallbacks {
  /** Learned: this host has no `/responses` (404/405/501). Stay on Completions. */
  responsesUnavailable = false;

  constructor(private readonly config: GatewayRuntimeConfig) {}

  /** Whether `error` is answered by a fallback, so the failed attempt is retried without spending retry budget. */
  reattempt(
    error: unknown,
    request: ChatCompletionRequest,
    stream: boolean,
    omittedFields: Set<string>,
    sent: TransportAttempt
  ): boolean {
    return (
      this.consumeResponsesFallback(error, sent) ||
      tryDropUnsupportedWireParameter(
        this.config,
        this.responsesUnavailable,
        error,
        request,
        stream,
        omittedFields
      ) ||
      tryRenameUnsupportedWireParameter(
        this.config,
        this.responsesUnavailable,
        error,
        request,
        stream,
        omittedFields
      )
    );
  }

  private consumeResponsesFallback(error: unknown, sent: TransportAttempt): boolean {
    if (sent.parseMode !== "responses") return false;
    // A host with no Chat Completions has nothing to fall back to.
    const shape = resolveOpenAiResponsesHostShape(
      this.config.provider ? { provider: this.config.provider } : {}
    );
    if (shape.responsesOnly) return false;
    if (!isMissingOpenAiResponsesEndpoint(error)) return false;
    this.responsesUnavailable = true;
    return true;
  }
}
