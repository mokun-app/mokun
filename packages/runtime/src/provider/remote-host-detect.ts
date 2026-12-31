/**
 * Which hosted API family a provider base URL points at — the one owner of
 * host detection for the wire policy (`remote-wire-policy.ts`) and the cache
 * policy (`host-cache-policy.ts`).
 */

export function isGeminiEndpoint(provider: string | undefined, baseUrl: string): boolean {
  return provider === "gemini" || /googleapis\.com/.test(hostnameOf(baseUrl));
}

/** Anthropic's own API, not a proxy or a compatible host in front of a Claude model. */
export function isAnthropicApiEndpoint(baseUrl: string): boolean {
  return hostnameOf(baseUrl) === "api.anthropic.com";
}

export function isFireworksEndpoint(provider: string | undefined, baseUrl: string): boolean {
  return provider === "fireworks" || /fireworks\.ai/.test(hostnameOf(baseUrl));
}

export function isDashscopeCompatEndpoint(provider: string | undefined, baseUrl: string): boolean {
  const hay = `${provider ?? ""} ${hostnameOf(baseUrl)} ${baseUrl}`.toLowerCase();
  // Aliyun only — never match on a generic `compatible-mode` path, and never
  // treat multi-lab aggregators as Dashscope (they share one /models list).
  if (/edenai|portkey|litellm|helicone/.test(hay)) return false;
  return /dashscope|aliyuncs/.test(hay);
}

export function hostnameOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).hostname.toLowerCase();
  } catch {
    return baseUrl.toLowerCase();
  }
}

export function isDeepSeekEndpoint(provider: string | undefined, baseUrl: string): boolean {
  return provider === "deepseek" || /(?:^|\.)deepseek\.com$/.test(hostnameOf(baseUrl));
}

export function isXaiEndpoint(provider: string | undefined, baseUrl: string): boolean {
  return provider === "xai" || /(?:^|\.)x\.ai$/.test(hostnameOf(baseUrl));
}

export function isMistralEndpoint(provider: string | undefined, baseUrl: string): boolean {
  return provider === "mistral" || /(?:^|\.)mistral\.ai$/.test(hostnameOf(baseUrl));
}

export function isTogetherEndpoint(provider: string | undefined, baseUrl: string): boolean {
  return (
    provider === "together" || /(?:^|\.)(?:together\.ai|together\.xyz)$/.test(hostnameOf(baseUrl))
  );
}

/** Hosts whose docs name `prompt_cache_key` as the cache-routing hint (besides first-party OpenAI / Azure). */
export function isBodyCacheKeyEndpoint(provider: string | undefined, baseUrl: string): boolean {
  if (provider === "cerebras" || provider === "deepinfra" || provider === "moonshot") return true;
  return (
    isMistralEndpoint(provider, baseUrl) ||
    isTogetherEndpoint(provider, baseUrl) ||
    /(?:^|\.)(?:cerebras\.ai|deepinfra\.com|moonshot\.ai|moonshot\.cn)$/.test(hostnameOf(baseUrl))
  );
}

/** First-party OpenAI-compat hosts that speak `thinking:{type}` (not Chat Completions-only). */
export function isNativeThinkingEndpoint(provider: string | undefined, baseUrl: string): boolean {
  if (isDeepSeekEndpoint(provider, baseUrl)) return true;
  if (provider === "moonshot" || provider === "zai" || provider === "minimax") return true;
  return /(?:^|\.)(?:moonshot\.ai|moonshot\.cn|kimi\.ai|z\.ai|bigmodel\.cn|minimax\.io|minimax\.chat|minimaxi\.com)$/.test(
    hostnameOf(baseUrl)
  );
}

export function isOpenRouterEndpoint(provider: string | undefined, baseUrl: string): boolean {
  if (provider === "openrouter") return true;
  return /openrouter\.ai/.test(hostnameOf(baseUrl));
}

/** OpenCode inference gateway (Go / Zen): many labs' models behind one OpenAI-compatible route. */
export function isOpenCodeEndpoint(provider: string | undefined, baseUrl: string): boolean {
  if (provider === "opencodego") return true;
  return /(?:^|\.)opencode\.ai$/.test(hostnameOf(baseUrl));
}

export function isGroqEndpoint(provider: string | undefined, baseUrl: string): boolean {
  if (provider === "groq") return true;
  return /(?:^|\.)groq\.com$/.test(hostnameOf(baseUrl));
}

export function isAzureFoundryEndpoint(_provider: string | undefined, baseUrl: string): boolean {
  const host = hostnameOf(baseUrl);
  // GitHub Models is a multi-lab catalog — aggregator, not Azure OpenAI.
  if (/models\.inference\.ai\.azure\.com|models\.github\.ai/.test(host)) return false;
  return /(?:openai\.azure\.com|cognitiveservices\.azure\.com|services\.ai\.azure\.com)$/.test(
    host
  );
}

export function isOpenAiFirstPartyEndpoint(baseUrl: string): boolean {
  return /(?:^|\.)openai\.com$/.test(hostnameOf(baseUrl));
}

export function isFirstPartyChatEndpoint(baseUrl: string): boolean {
  return (
    isOpenAiFirstPartyEndpoint(baseUrl) ||
    isTogetherEndpoint(undefined, baseUrl) ||
    isXaiEndpoint(undefined, baseUrl) ||
    isMistralEndpoint(undefined, baseUrl)
  );
}

/** The settings-provider family a Chat Completions request is shaped for. */
export type ChatHostKind =
  | "openai"
  | "azure"
  | "openrouter"
  | "deepseek"
  | "xai"
  | "groq"
  | "fireworks"
  | "gemini"
  | "mistral"
  | "together"
  | "custom";

const CHAT_HOST_PROBES: readonly (readonly [
  ChatHostKind,
  (provider: string | undefined, baseUrl: string) => boolean
])[] = [
  ["gemini", isGeminiEndpoint],
  ["fireworks", isFireworksEndpoint],
  ["groq", isGroqEndpoint],
  ["openrouter", isOpenRouterEndpoint],
  ["azure", isAzureFoundryEndpoint],
  ["xai", isXaiEndpoint],
  ["openai", (_provider, baseUrl) => isOpenAiFirstPartyEndpoint(baseUrl)],
  ["mistral", isMistralEndpoint],
  ["together", isTogetherEndpoint],
  ["deepseek", isDeepSeekEndpoint]
];

const CHAT_HOST_KINDS: ReadonlySet<string> = new Set(CHAT_HOST_PROBES.map(([kind]) => kind));

/**
 * Chat-wire family from the live base URL, so a `custom` / `custom:<slot>`
 * provider pointed at a first-party host is shaped like the named provider.
 * The settings provider id only decides when the URL names no known host.
 */
export function resolveChatHostKind(provider: string | undefined, baseUrl?: string): ChatHostKind {
  if (baseUrl) {
    const byUrl = CHAT_HOST_PROBES.find(([, probe]) => probe(undefined, baseUrl));
    if (byUrl) return byUrl[0];
  }
  return provider && CHAT_HOST_KINDS.has(provider) ? (provider as ChatHostKind) : "custom";
}

/**
 * Hostnames / URL markers for multi-lab OpenAI-compat gateways. One `/models`
 * list, many upstream labs — never apply a single lab's extra fields to every
 * route. First-party OpenRouter / Together stay on their own policies.
 */
const AGGREGATOR_HOST_MARKERS = [
  "edenai",
  "portkey",
  "helicone",
  "litellm",
  "deepinfra",
  "novita",
  "siliconflow",
  "hyperbolic",
  "friendli",
  "lambda.ai",
  "nebius",
  "aimlapi",
  "openpipe",
  "huggingface",
  "hf.co",
  "gateway.ai.cloudflare",
  "ai-gateway",
  "ppio",
  "infiniai",
  "volces.com",
  "volcengine",
  "aihubmix",
  "chutes.ai",
  "featherless",
  "replicate.com",
  "runpod.",
  "models.github.ai",
  "models.inference.ai.azure.com",
  "ai-gateway.vercel.sh",
  "vercel.ai",
  "inference.net",
  "parasail",
  "nscale.",
  "databricks.com",
  "azuredatabricks.net",
  "lepton.ai",
  "baseten.co",
  "anyscale.com"
] as const;

export function isAggregatorEndpoint(provider: string | undefined, baseUrl: string): boolean {
  if (provider === "openrouter" || provider === "together") return false;
  const hay = `${provider ?? ""} ${hostnameOf(baseUrl)} ${baseUrl}`.toLowerCase();
  return AGGREGATOR_HOST_MARKERS.some((marker) => hay.includes(marker));
}

/** Strict Chat Completions shims that 400 on stream_options / presence_penalty. */
export function isStrictCompatEndpoint(baseUrl: string): boolean {
  const host = hostnameOf(baseUrl);
  return /(?:^|\.)(?:cerebras\.ai|sambanova\.ai|perplexity\.ai|nvidia\.com)$/.test(host);
}
