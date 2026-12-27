/**
 * The gateway of an app with no provider chosen: it holds no endpoint, so
 * nothing on the network is ever contacted on its behalf — no model listing,
 * no capability probe, no ping. A request fails at once with a typed error
 * that clients render as "choose a provider" instead of a connection failure.
 */

import type {
  ChatCompletionChunk,
  ChatCompletionRequest,
  ChatCompletionResponse
} from "../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "./provider-types.js";

export class ProviderNotSelectedError extends Error {
  constructor() {
    super("No provider selected: choose one in Settings › Providers.");
    this.name = "ProviderNotSelectedError";
  }
}

/** A custom server slot nobody gave a base URL: there is nothing to ask. */
export class ProviderNotSetUpError extends Error {
  constructor() {
    super("This provider has no base URL yet.");
    this.name = "ProviderNotSetUpError";
  }
}

async function* neverOpened(): AsyncGenerator<never> {
  yield* [];
  await Promise.reject(new ProviderNotSelectedError());
}

export class UnselectedProviderGateway implements ProviderGateway {
  listModels(): Promise<[]> {
    return Promise.resolve([]);
  }

  createChatCompletion(
    _request: ChatCompletionRequest,
    _abortSignal?: AbortSignal
  ): Promise<ChatCompletionResponse> {
    return Promise.reject(new ProviderNotSelectedError());
  }

  /** Fails on the first read, like a stream that never opened. */
  streamChatCompletion(): AsyncGenerator<ChatCompletionChunk> {
    return neverOpened();
  }

  ping(): Promise<boolean> {
    return Promise.resolve(false);
  }

  updateConfig(): void {}

  getEndpointUrl(): string {
    return "";
  }

  getProviderIdentity(): string {
    return "unselected";
  }
}
