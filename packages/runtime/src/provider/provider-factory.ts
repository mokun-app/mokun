/**
 * Builds the right gateway from the active provider settings.
 * Called on startup and whenever the user changes provider in the UI.
 */

import { reportingAuthRejections } from "./auth-rejection-report.js";
import {
  OpenAICompatibleGateway,
  type OpenAICompatibleProviderConfig
} from "./openai-compatible-gateway.js";
import { DEFAULT_REQUEST_TIMEOUT_MS } from "@mokun/core";
import { LocalEngineGateway } from "./local-engine-gateway.js";
import { localEngine } from "../local-engine/local-engine.js";
import { AnthropicGateway } from "./anthropic-gateway.js";
import { ChatgptPlanGateway } from "./chatgpt-plan/chatgpt-plan-gateway.js";
import { chatgptPlanSession } from "./chatgpt-plan/chatgpt-plan-registry.js";
import { GeminiGateway, geminiNativeBaseUrl, isGeminiNativeBaseUrl } from "./gemini-gateway.js";
import {
  normalizeAzureOpenAIBaseUrl,
  parseAzureDeploymentIds,
  parseAzureDeploymentRefs
} from "./azure-openai-config.js";
import { setDeclaredModelRefs } from "../models/model-identity.js";
import { resolveHostedTransportPolicy } from "./hosted-transport-policy.js";
import { DEFAULT_GATEWAY_MAX_RETRIES } from "./gateway-retry.js";
import { normalizeProviderBaseUrl } from "../models/provider-url-utils.js";
import { type ProviderGateway, type ProviderType } from "../models/provider-types.js";
import { PROVIDER_REGISTRY, isLocalProvider } from "../models/provider-registry.js";
import { UnselectedProviderGateway } from "../models/unselected-provider-gateway.js";
import { defaultProviderId, hasSelectedProvider } from "../models/role-provider-policy.js";
import type { AppSettings } from "../settings/app-settings.js";
import { PLACEHOLDER_PROVIDER_API_KEY } from "../settings/default-settings.js";
import {
  listCustomProviderSlots,
  resolveCustomSlot
} from "../settings/provider-catalog-settings.js";
import {
  customProviderWireId,
  isCustomProviderId,
  LEGACY_CUSTOM_SLOT_ID
} from "../models/custom-provider-id.js";

function resolveProviderKind(provider: string): ProviderType {
  const id = provider.trim();
  if (isCustomProviderId(id)) return "custom";
  if (Object.prototype.hasOwnProperty.call(PROVIDER_REGISTRY, id)) {
    return id as ProviderType;
  }
  return "custom";
}

/** The key a provider holds in `providerApiKeys[id]`; empty when none is set. */
function keyedApiKey(settings: AppSettings, provider: string): string {
  return settings.providerApiKeys?.[provider]?.trim() ?? "";
}

/** A catalog provider's endpoint and key (`ProviderMeta.keyedCredentials`). */
function keyedProviderConnection(
  settings: AppSettings,
  provider: ProviderType
): { baseUrl: string; apiKey: string } {
  return {
    baseUrl:
      settings.providerBaseUrls?.[provider]?.trim() || PROVIDER_REGISTRY[provider].defaultBaseUrl,
    apiKey: keyedApiKey(settings, provider)
  };
}

/**
 * Settings field holding each hosted vendor's own key. The global
 * `providerApiKey` (env default, legacy custom key) is never a fallback here:
 * it belongs to whatever endpoint the user configured it for, and would
 * otherwise be sent to the vendor as a bearer.
 */
const HOSTED_KEY_FIELDS = {
  anthropic: "anthropicApiKey",
  openrouter: "openRouterApiKey",
  openai: "openAiApiKey",
  azure: "azureApiKey",
  gemini: "geminiApiKey",
  deepseek: "deepSeekApiKey",
  mistral: "mistralApiKey",
  xai: "xAiApiKey",
  groq: "groqApiKey",
  together: "togetherApiKey",
  fireworks: "fireworksApiKey"
} as const satisfies Partial<Record<ProviderType, keyof AppSettings>>;

function hostedApiKey(settings: AppSettings, provider: keyof typeof HOSTED_KEY_FIELDS): string {
  return settings[HOSTED_KEY_FIELDS[provider]] ?? "";
}

/** Build a config object for an OpenAI-compatible provider from settings. */
function openAiConfig(
  baseUrl: string,
  apiKey: string,
  settings: AppSettings,
  provider?: ProviderType,
  extras?: Pick<OpenAICompatibleProviderConfig, "authStyle" | "configuredModelIds" | "routing">
): OpenAICompatibleProviderConfig {
  const isLocal = isLocalProvider(provider);
  const requestTimeoutMs = settings.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const transport = resolveHostedTransportPolicy({ baseUrl });
  return {
    baseUrl,
    // Without a key the gateway sends no auth header at all.
    apiKey,
    ...(provider ? { provider } : {}),
    ...(extras?.authStyle ? { authStyle: extras.authStyle } : {}),
    ...(extras?.configuredModelIds ? { configuredModelIds: extras.configuredModelIds } : {}),
    ...(extras?.routing ? { routing: extras.routing } : {}),
    requestTimeoutMs,
    // Hosted: longer inter-chunk patience; loopback: keep request timeout.
    streamIdleTimeoutMs: transport.hosted
      ? Math.max(requestTimeoutMs, transport.streamIdleTimeoutMs)
      : requestTimeoutMs,
    maxRetries: settings.maxRetries ?? DEFAULT_GATEWAY_MAX_RETRIES,
    circuitBreakerThreshold: isLocal ? 20 : 5,
    circuitBreakerWindowMs: isLocal ? 10_000 : 30_000
  };
}

/**
 * OpenRouter `provider` object from the settings field: an order pins the
 * listed upstream hosts and disables fallback, so one model is served (and
 * measured) by one host — different hosts quantize and template differently.
 */
export function openRouterRouting(
  order: string | undefined
): Readonly<Record<string, unknown>> | undefined {
  const hosts = (order ?? "")
    .split(/[\s,;]+/)
    .map((host) => host.trim())
    .filter(Boolean);
  return hosts.length > 0 ? { order: [...new Set(hosts)], allow_fallbacks: false } : undefined;
}

/** Config for a native (non-OpenAI-wire) hosted gateway: Anthropic, Gemini. */
function nativeHostedConfig(baseUrl: string, apiKey: string, settings: AppSettings) {
  const requestTimeoutMs = settings.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const transport = resolveHostedTransportPolicy({ baseUrl });
  return {
    baseUrl,
    apiKey,
    requestTimeoutMs,
    streamIdleTimeoutMs: transport.hosted
      ? Math.max(requestTimeoutMs, transport.streamIdleTimeoutMs)
      : requestTimeoutMs,
    maxRetries: settings.maxRetries ?? DEFAULT_GATEWAY_MAX_RETRIES
  };
}

interface ProviderEndpoint {
  baseUrl: string;
  /** Unredacted; empty when the settings hold none. */
  apiKey: string;
}

/**
 * The endpoint and key a provider is reached at, as the settings name them.
 * The gateway and the connection info both read this, so a typed address
 * reaches the wire the same way everywhere.
 */
function providerEndpoint(settings: AppSettings, provider: ProviderType): ProviderEndpoint {
  const { baseUrl, apiKey } = settingsEndpoint(settings, provider);
  return { baseUrl: normalizeProviderBaseUrl(baseUrl, provider), apiKey };
}

/** The host's address and key, never a setting. */
function ownEngineEndpoint(): ProviderEndpoint {
  const { home } = localEngine().client;
  return { baseUrl: home.baseUrl(), apiKey: home.apiKey() };
}

function settingsEndpoint(settings: AppSettings, provider: ProviderType): ProviderEndpoint {
  const meta = PROVIDER_REGISTRY[provider] ?? PROVIDER_REGISTRY.custom;
  if (meta.keyedCredentials) return keyedProviderConnection(settings, provider);
  // Signed-in providers keep their tokens in the runtime, never in a settings key.
  if (meta.signIn) return { baseUrl: meta.defaultBaseUrl, apiKey: "" };
  if (meta.ownEngine) return ownEngineEndpoint();
  switch (provider) {
    case "anthropic":
      return {
        baseUrl: settings.anthropicBaseUrl || meta.defaultBaseUrl,
        apiKey: hostedApiKey(settings, provider)
      };
    case "openrouter":
      return {
        baseUrl: settings.openRouterBaseUrl || meta.defaultBaseUrl,
        apiKey: hostedApiKey(settings, provider)
      };
    case "azure":
      return {
        baseUrl: normalizeAzureOpenAIBaseUrl(settings.azureEndpoint || ""),
        apiKey: hostedApiKey(settings, provider)
      };
    case "gemini":
      return {
        baseUrl: geminiNativeBaseUrl(meta.defaultBaseUrl),
        apiKey: hostedApiKey(settings, provider)
      };
    case "openai":
    case "deepseek":
    case "mistral":
    case "xai":
    case "groq":
    case "together":
    case "fireworks":
      return { baseUrl: meta.defaultBaseUrl, apiKey: hostedApiKey(settings, provider) };
    case "ollama":
      return {
        baseUrl: settings.ollamaBaseUrl || meta.defaultBaseUrl,
        apiKey: keyedApiKey(settings, provider)
      };
    case "lmstudio":
      return {
        baseUrl: settings.lmStudioBaseUrl || meta.defaultBaseUrl,
        apiKey: keyedApiKey(settings, provider)
      };
    case "custom":
    default:
      return customEndpoint(settings, settings.provider ?? "custom");
  }
}

/**
 * A custom server's own address and key. Only the `default` slot is completed
 * from the single-server settings fields: they describe that one server, so on
 * any other slot they would send its key to a stranger.
 */
function customEndpoint(settings: AppSettings, provider: string): ProviderEndpoint {
  const slot = resolveCustomSlot(settings, provider);
  if (!slot) return { baseUrl: "", apiKey: "" };
  if (slot.id !== LEGACY_CUSTOM_SLOT_ID) {
    return { baseUrl: slot.baseUrl, apiKey: slot.apiKey ?? "" };
  }
  return {
    baseUrl: slot.baseUrl || settings.customProviderBaseUrl || settings.providerUrl || "",
    apiKey: slot.apiKey || settings.customProviderApiKey || settings.providerApiKey || ""
  };
}

/**
 * Create the right ProviderGateway for the given settings.
 * Returns an OpenAICompatibleGateway for all OpenAI-compat providers, an
 * AnthropicGateway for Anthropic, and a GeminiGateway for Gemini (also for a
 * custom provider pointed at the native Gemini API; a custom provider on
 * Google's `…/openai` compat URL stays OpenAI-compatible).
 */
export function createGateway(settings: AppSettings): ProviderGateway {
  if (!hasSelectedProvider(settings)) return new UnselectedProviderGateway();
  const provider = defaultProviderId(settings);
  // A removed server leaves nothing to contact: the same "choose a provider" answer.
  if (resolveProviderKind(provider) === "custom" && !resolveCustomSlot(settings, provider)) {
    return new UnselectedProviderGateway();
  }
  return reportingAuthRejections(
    buildGateway(settings),
    provider,
    providerApiKeyOf(settings, provider).length > 0
  );
}

/** The concrete gateway of the settings' chosen provider. */
function buildGateway(settings: AppSettings): ProviderGateway {
  const provider = resolveProviderKind(defaultProviderId(settings));
  const { baseUrl, apiKey } = providerEndpoint(settings, provider);
  if (PROVIDER_REGISTRY[provider]?.signIn === "chatgpt-plan") {
    const inner = new OpenAICompatibleGateway(openAiConfig(baseUrl, "", settings, provider));
    return new ChatgptPlanGateway(inner, chatgptPlanSession());
  }

  switch (provider) {
    case "mokun":
      return new LocalEngineGateway(
        localEngine(),
        settings.localEngine,
        (url) => new OpenAICompatibleGateway(openAiConfig(url, apiKey, settings, provider))
      );

    case "anthropic":
      return new AnthropicGateway(nativeHostedConfig(baseUrl, apiKey, settings));

    case "gemini":
      return new GeminiGateway(nativeHostedConfig(baseUrl, apiKey, settings));

    case "openrouter": {
      const routing = openRouterRouting(settings.openRouterProviderOrder);
      return new OpenAICompatibleGateway(
        openAiConfig(baseUrl, apiKey, settings, provider, routing ? { routing } : undefined)
      );
    }

    case "azure":
      setDeclaredModelRefs("azure", parseAzureDeploymentRefs(settings.azureDeployments));
      return new OpenAICompatibleGateway(
        openAiConfig(baseUrl, apiKey, settings, provider, {
          authStyle: "azure-api-key",
          configuredModelIds: parseAzureDeploymentIds(settings.azureDeployments)
        })
      );

    case "custom": {
      if (isGeminiNativeBaseUrl(baseUrl)) {
        return new GeminiGateway(nativeHostedConfig(baseUrl, apiKey, settings));
      }
      return new OpenAICompatibleGateway(openAiConfig(baseUrl, apiKey, settings, "custom"));
    }

    default:
      return new OpenAICompatibleGateway(openAiConfig(baseUrl, apiKey, settings, provider));
  }
}

/**
 * The key the settings hold for any provider, empty when none: the lookup
 * behind a provider's credential state. A custom slot answers with its own key
 * (the legacy card with its mirror fields), never with another provider's.
 * The built-in placeholder that card sends without a key of its own is none.
 */
export function providerApiKeyOf(settings: AppSettings, provider: string): string {
  if (isCustomProviderId(provider)) {
    const key = customEndpoint(settings, provider).apiKey.trim();
    return key === PLACEHOLDER_PROVIDER_API_KEY ? "" : key;
  }
  if (!Object.prototype.hasOwnProperty.call(PROVIDER_REGISTRY, provider)) return "";
  return settingsEndpoint(settings, provider as ProviderType).apiKey.trim();
}

/**
 * Derive the active baseUrl + apiKey from settings. The key is REDACTED by
 * default (display); `redact: false` is for host-side requests that must
 * authenticate like the gateway does (llama-server slot save/restore).
 */
export function getProviderConnectionInfo(
  settings: AppSettings,
  options: { redact?: boolean } = {}
): ProviderEndpoint {
  if (!hasSelectedProvider(settings)) return { baseUrl: "", apiKey: "" };
  const { baseUrl, apiKey } = providerEndpoint(
    settings,
    resolveProviderKind(defaultProviderId(settings))
  );
  return { baseUrl, apiKey: options.redact === false ? apiKey : redactApiKey(apiKey) };
}

/** A fixed mask: no prefix of the key leaves the process, so its length and start stay private. */
function redactApiKey(key: string): string {
  return key ? "••••" : "";
}

/**
 * Every model endpoint the user configured, not only the active one: the local
 * providers, a catalog provider pointed at another base URL, and each custom
 * slot. A sandboxed shell must reach none of the loopback ones.
 */
export function configuredModelEndpointUrls(settings: AppSettings): string[] {
  const providers = [
    ...Object.keys(PROVIDER_REGISTRY),
    ...listCustomProviderSlots(settings).map((slot) => customProviderWireId(slot.id))
  ];
  const urls = providers.map(
    (provider) => getProviderConnectionInfo({ ...settings, provider }).baseUrl
  );
  return [...new Set(urls.filter((url) => url.length > 0))];
}
