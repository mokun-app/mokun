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

/** A registry provider that runs on the user's own machine or network (LM Studio, Ollama, llama.cpp). */
export function isLocalProvider(id: string | undefined): boolean {
  const key = id?.trim().toLowerCase() ?? "";
  return (
    Object.prototype.hasOwnProperty.call(PROVIDER_REGISTRY, key) &&
    PROVIDER_REGISTRY[key as ProviderType].isLocal
  );
}

/**
 * Providers whose API key lives in `providerApiKeys[id]` (credential `providerApiKey:<id>`): the
 * catalog providers (`ProviderMeta.keyedCredentials`) and every local server, where the key is
 * optional (llama-server `--api-key`, LM Studio auth, a reverse proxy).
 */
export function isKeyedCredentialProvider(id: string): boolean {
  return (
    Object.prototype.hasOwnProperty.call(PROVIDER_REGISTRY, id) &&
    (PROVIDER_REGISTRY[id as ProviderType].keyedCredentials === true ||
      (PROVIDER_REGISTRY[id as ProviderType].isLocal &&
        !PROVIDER_REGISTRY[id as ProviderType].ownEngine))
  );
}

export const PROVIDER_REGISTRY: Record<ProviderType, ProviderMeta> = {
  mokun: {
    id: "mokun",
    name: "Mokun",
    description: "Runs on this computer · powered by llama.cpp",
    isLocal: true,
    requiresApiKey: false,
    defaultBaseUrl: "",
    ownEngine: true
  },
  lmstudio: {
    id: "lmstudio",
    name: "LM Studio",
    description: "Run models locally with LM Studio",
    isLocal: true,
    requiresApiKey: false,
    defaultBaseUrl: "http://localhost:1234/v1",
    docsUrl: "https://lmstudio.ai"
  },
  ollama: {
    id: "ollama",
    name: "Ollama",
    description: "Run models locally with Ollama",
    isLocal: true,
    requiresApiKey: false,
    defaultBaseUrl: "http://localhost:11434/v1",
    docsUrl: "https://ollama.ai"
  },
  llamacpp: {
    id: "llamacpp",
    name: "llama.cpp",
    description: "Run models locally with llama-server",
    isLocal: true,
    requiresApiKey: false,
    defaultBaseUrl: "http://127.0.0.1:8080/v1",
    docsUrl: "https://github.com/ggml-org/llama.cpp/tree/master/tools/server",
    keyedCredentials: true
  },
  openrouter: {
    id: "openrouter",
    authoritativeModelCatalog: true,
    unlistedIdForms: {
      variantSeparator: ":",
      listedVariants: ["free"],
      passthroughPrefixes: ["@"]
    },
    name: "OpenRouter",
    description: "Access 200+ models from one API",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    docsUrl: "https://openrouter.ai/keys"
  },
  anthropic: {
    id: "anthropic",
    name: "Anthropic",
    description: "Claude models by Anthropic",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.anthropic.com",
    docsUrl: "https://console.anthropic.com/settings/keys"
  },
  openai: {
    id: "openai",
    authoritativeModelCatalog: true,
    name: "OpenAI",
    description: "GPT-5.6, o-series and more",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.openai.com/v1",
    docsUrl: "https://platform.openai.com/api-keys"
  },
  azure: {
    id: "azure",
    name: "Azure OpenAI",
    description: "Azure OpenAI / Microsoft Foundry deployments",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "",
    docsUrl: "https://learn.microsoft.com/azure/ai-foundry/openai/api-version-lifecycle"
  },
  gemini: {
    id: "gemini",
    authoritativeModelCatalog: true,
    name: "Google Gemini",
    description: "Gemini 3.x Pro and Flash",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    docsUrl: "https://aistudio.google.com/app/apikey"
  },
  deepseek: {
    id: "deepseek",
    authoritativeModelCatalog: true,
    name: "DeepSeek",
    description: "DeepSeek V4 and R1 reasoning models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.deepseek.com/v1",
    docsUrl: "https://platform.deepseek.com/api_keys"
  },
  mistral: {
    id: "mistral",
    name: "Mistral AI",
    description: "Mistral Large, Codestral and more",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.mistral.ai/v1",
    docsUrl: "https://console.mistral.ai/api-keys"
  },
  xai: {
    id: "xai",
    name: "xAI",
    description: "Grok models by xAI",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.x.ai/v1",
    docsUrl: "https://console.x.ai"
  },
  groq: {
    id: "groq",
    authoritativeModelCatalog: true,
    name: "Groq",
    description: "Fast inference for open-source models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.groq.com/openai/v1",
    docsUrl: "https://console.groq.com/keys"
  },
  together: {
    id: "together",
    name: "Together AI",
    description: "Open-source models, fast and affordable",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.together.xyz/v1",
    docsUrl: "https://api.together.ai/settings/api-keys"
  },
  fireworks: {
    id: "fireworks",
    name: "Fireworks AI",
    description: "Fast inference for fine-tuned models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.fireworks.ai/inference/v1",
    docsUrl: "https://fireworks.ai/account/api-keys"
  },
  edenai: {
    id: "edenai",
    name: "Eden AI",
    description: "One key for many labs' models, billed through Eden AI",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.edenai.run/v3",
    docsUrl: "https://app.edenai.run/admin/iam/api-keys",
    keyedCredentials: true,
    baseUrlChoices: [
      { label: "Global", baseUrl: "https://api.edenai.run/v3" },
      { label: "EU", baseUrl: "https://api.eu.edenai.run/v3" }
    ]
  },
  cerebras: {
    id: "cerebras",
    name: "Cerebras",
    description: "Very fast inference for open-weight models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.cerebras.ai/v1",
    docsUrl: "https://cloud.cerebras.ai/platform/api-keys",
    keyedCredentials: true
  },
  sambanova: {
    id: "sambanova",
    name: "SambaNova",
    description: "Fast inference for open-weight models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.sambanova.ai/v1",
    docsUrl: "https://cloud.sambanova.ai/apis",
    keyedCredentials: true
  },
  deepinfra: {
    id: "deepinfra",
    name: "DeepInfra",
    description: "Low-cost hosting for open-weight models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.deepinfra.com/v1/openai",
    docsUrl: "https://deepinfra.com/dash/api_keys",
    keyedCredentials: true
  },
  novita: {
    id: "novita",
    name: "Novita AI",
    description: "Low-cost hosting for open-weight models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.novita.ai/openai",
    docsUrl: "https://novita.ai/settings/key-management",
    keyedCredentials: true
  },
  nebius: {
    id: "nebius",
    name: "Nebius",
    description: "Open-weight models on Nebius Token Factory",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.tokenfactory.nebius.com/v1",
    docsUrl: "https://tokenfactory.nebius.com/",
    keyedCredentials: true
  },
  moonshot: {
    id: "moonshot",
    name: "Moonshot AI",
    description: "Kimi models from their lab",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.moonshot.ai/v1",
    docsUrl: "https://platform.kimi.ai/console/api-keys",
    keyedCredentials: true,
    baseUrlChoices: [
      { label: "International", baseUrl: "https://api.moonshot.ai/v1" },
      { label: "China", baseUrl: "https://api.moonshot.cn/v1" }
    ]
  },
  zai: {
    id: "zai",
    name: "Z.AI",
    description: "GLM models from their lab",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.z.ai/api/paas/v4",
    docsUrl: "https://z.ai/manage-apikey/apikey-list",
    keyedCredentials: true,
    baseUrlChoices: [
      { label: "International", baseUrl: "https://api.z.ai/api/paas/v4" },
      { label: "Coding plan", baseUrl: "https://api.z.ai/api/coding/paas/v4" },
      { label: "China (BigModel)", baseUrl: "https://open.bigmodel.cn/api/paas/v4" },
      { label: "China coding plan", baseUrl: "https://open.bigmodel.cn/api/coding/paas/v4" }
    ]
  },
  dashscope: {
    id: "dashscope",
    name: "Alibaba Model Studio",
    description: "Qwen models through DashScope",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
    docsUrl: "https://modelstudio.console.alibabacloud.com/?tab=playground#/api-key",
    keyedCredentials: true,
    baseUrlChoices: [
      {
        label: "International (Singapore)",
        baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1"
      },
      { label: "China (Beijing)", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1" },
      { label: "US (Virginia)", baseUrl: "https://dashscope-us.aliyuncs.com/compatible-mode/v1" }
    ]
  },
  minimax: {
    id: "minimax",
    name: "MiniMax",
    description: "MiniMax models from their lab",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.minimax.io/v1",
    docsUrl: "https://www.minimax.io/platform/user-center/basic-information/interface-key",
    keyedCredentials: true,
    baseUrlChoices: [
      { label: "International", baseUrl: "https://api.minimax.io/v1" },
      { label: "China", baseUrl: "https://api.minimaxi.com/v1" }
    ]
  },
  opencodego: {
    id: "opencodego",
    name: "OpenCode Go",
    description: "Open-weight coding models on the OpenCode Go plan",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://opencode.ai/inference/go/openai/v1",
    docsUrl: "https://opencode.ai/console",
    keyedCredentials: true
  },
  chatgpt: {
    id: "chatgpt",
    name: "ChatGPT",
    description: "Use your ChatGPT plan: sign in, no API key",
    isLocal: false,
    requiresApiKey: false,
    defaultBaseUrl: "https://api.openai.com/v1",
    signIn: "chatgpt-plan"
  },
  custom: {
    id: "custom",
    name: "Custom",
    description: "Any OpenAI-compatible endpoint",
    isLocal: false,
    requiresApiKey: false,
    defaultBaseUrl: ""
  }
};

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
