/**
 * Provider abstraction layer — supports swapping the underlying LLM provider
 * at runtime without restarting the agent.
 */

import type {
  ProviderConfig,
  ProviderModel,
  ChatCompletionRequest,
  ChatCompletionResponse,
  ChatCompletionChunk,
  StreamingTelemetryCallbacks
} from "../provider/openai-compatible-gateway.js";
import type { ProviderUsageReport } from "../contracts/provider-usage.js";

export type ProviderType =
  | "mokun"
  | "lmstudio"
  | "ollama"
  | "llamacpp"
  | "openrouter"
  | "anthropic"
  | "openai"
  | "azure"
  | "gemini"
  | "deepseek"
  | "mistral"
  | "xai"
  | "groq"
  | "together"
  | "fireworks"
  | "edenai"
  | "cerebras"
  | "sambanova"
  | "deepinfra"
  | "novita"
  | "nebius"
  | "moonshot"
  | "zai"
  | "dashscope"
  | "minimax"
  | "opencodego"
  | "chatgpt"
  | "custom";

export interface ProviderMeta {
  id: ProviderType;
  name: string;
  description: string;
  isLocal: boolean;
  requiresApiKey: boolean;
  defaultBaseUrl: string;
  docsUrl?: string;
  /**
   * The provider's live model listing is the complete set of ids this account
   * can call — no unlisted aliases, deployments, routing suffixes or JIT loads
   * — so an id absent from a fresh listing is a dead id
   * (`models/model-availability.ts`). Unset = the listing proves nothing.
   */
  authoritativeModelCatalog?: true;
  /**
   * Id forms an authoritative provider accepts without listing them. An id is
   * still offered when it is `<listed id><variantSeparator><variant>` (routing
   * variants) unless the variant is in `listedVariants` — those are listed as
   * ids of their own, so a retired one is gone whatever its base id does. An id
   * starting with a `passthroughPrefixes` entry is the account's own and never
   * listed, so the listing proves nothing about it.
   */
  unlistedIdForms?: {
    variantSeparator?: string;
    listedVariants?: readonly string[];
    passthroughPrefixes?: readonly string[];
  };
  /**
   * A catalog provider: OpenAI-compatible, keyed by its id alone — API key in
   * `providerApiKeys[id]` (credential `providerApiKey:<id>`), optional base URL
   * in `providerBaseUrls[id]`. No settings field, factory case or client switch
   * of its own; the gateway is built from this row.
   */
  keyedCredentials?: true;
  /** Other official endpoints of the same API (regions, plans), offered as base URL choices. */
  baseUrlChoices?: ReadonlyArray<{ label: string; baseUrl: string }>;
  /**
   * The provider has no API key: the user signs in with an account and the
   * runtime holds the tokens (`provider/chatgpt-plan/`). Clients show a sign-in
   * card instead of key and URL fields.
   */
  signIn?: "chatgpt-plan";
  /** Mokun runs the server itself (`local-engine/`): it has no address or key a user could enter. */
  ownEngine?: true;
}

/** A gateway's last successful live model listing (see `ProviderGateway.knownModelCatalog`). */
export interface KnownModelCatalog {
  ids: readonly string[];
  fetchedAt: number;
  /** HTTP validator of the listing, for a conditional re-fetch. */
  etag?: string;
}

/** A previously persisted listing a gateway starts from; it never counts as live. */
export interface ModelCatalogSeed {
  models: ProviderModel[];
  fetchedAt: number;
  etag?: string;
}

/** Minimal interface satisfied by all gateway implementations. */
/** A host-side prompt cache that lapses when no request reads it. */
export interface ProviderPromptCache {
  lifetimeMs: number;
  /**
   * Reads the cached prompt of `request` without generating anything, which
   * restarts its lifetime. Undefined when this request cannot be repeated that way.
   */
  refresh(
    request: ChatCompletionRequest,
    abortSignal?: AbortSignal
  ): Promise<ProviderUsageReport | undefined>;
}

export interface ProviderGateway {
  listModels(forceRefresh?: boolean): Promise<ProviderModel[]>;
  createChatCompletion(
    request: ChatCompletionRequest,
    abortSignal?: AbortSignal
  ): Promise<ChatCompletionResponse>;
  streamChatCompletion(
    request: ChatCompletionRequest,
    telemetry?: StreamingTelemetryCallbacks,
    abortSignal?: AbortSignal
  ): AsyncGenerator<ChatCompletionChunk>;
  /** Present when the host's prompt cache lapses with time and a request can refresh it. */
  readonly promptCache?: ProviderPromptCache | undefined;
  ping(): Promise<boolean>;
  updateConfig(
    patch: Partial<Pick<ProviderConfig, "requestTimeoutMs" | "maxRetries" | "streamIdleTimeoutMs">>
  ): void;
  /** Optional — used by hosted-transport recovery when present. */
  getEndpointUrl?(): string;
  /**
   * The last SUCCESSFUL live model listing (no network): ids plus the time
   * that fetch started. Undefined when the gateway never listed live or only
   * holds a fallback list — absence from a fallback proves nothing.
   */
  knownModelCatalog?(): KnownModelCatalog | undefined;
  /**
   * Start from a persisted listing so the first fetch can be conditional and a
   * failed one still has a list to show. A no-op once the gateway holds one.
   */
  seedModelCatalog?(seed: ModelCatalogSeed): void;
  /** Why the last listing attempt failed (cleared by a success), including failures that fell back to a cached list. */
  modelListFailure?(): string | undefined;
  /** HTTP status of that failure when the endpoint answered; undefined when it never did (or no failure). */
  modelListFailureStatus?(): number | undefined;
  /** Whether requests carry an API key; a 401/403 to a keyless request says nothing about a key. */
  sendsApiKey?(): boolean;
  /** Stable provider identity for request-context cache boundaries. */
  getProviderIdentity?(): string;
  /**
   * Auth headers this gateway's own endpoint accepts, for metadata probes on
   * that endpoint (context window, model descriptors). Absent or empty means
   * the probes go out unauthenticated. Callers send them only to URLs derived
   * from {@link getEndpointUrl}.
   */
  getProbeHeaders?(): Record<string, string>;
}

export type {
  ProviderConfig,
  ProviderModel,
  ChatCompletionRequest,
  ChatCompletionResponse,
  ChatCompletionChunk
};
