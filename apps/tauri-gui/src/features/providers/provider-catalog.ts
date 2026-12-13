/**
 * Provider catalog/domain tables: wire entry validation, the per-provider
 * non-secret field catalog (Swift `providerFields`), the API-key label row
 * (Swift `requiresApiKey` + custom), and the extra-slot naming rule. Shared
 * by the provider view and its tests; no React here.
 */

import { uiText } from "../../i18n/ui-text.js";

const LEGACY_CUSTOM_SLOT_ID = "default";

export interface ProviderEntry {
  id: string;
  name: string;
  description: string;
  isLocal: boolean;
  requiresApiKey: boolean;
  defaultBaseUrl: string;
  docsUrl?: string;
  isActive: boolean;
  /** Catalog provider: key in `providerApiKeys[id]`, base URL in `providerBaseUrls[id]` (runtime-owned). */
  keyedCredentials?: boolean;
  /** Signs in with an account (no API key, no base URL); `chatgpt-plan` = the user's ChatGPT subscription. */
  signIn?: "chatgpt-plan";
  /** Official alternative endpoints (regions, plans) offered for the base URL. */
  baseUrlChoices?: Array<{ label: string; baseUrl: string }>;
}

/**
 * Where a key is issued: a hosted provider's page. A local server has no key and its catalog `docsUrl` is the
 * product's home page, and a sign-in provider has no key at all, so neither offers one (Swift `keyPageUrl`).
 */
export function keyPageUrl(
  entry: Pick<ProviderEntry, "isLocal" | "docsUrl" | "signIn"> | undefined
): string | undefined {
  if (!entry || entry.isLocal || entry.signIn) return undefined;
  return entry.docsUrl;
}

export function readProviderEntry(value: unknown): ProviderEntry | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || record.id.length === 0) return null;
  if (typeof record.name !== "string" || typeof record.description !== "string") return null;
  if (typeof record.isLocal !== "boolean") return null;
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    isLocal: record.isLocal,
    requiresApiKey: record.requiresApiKey === true,
    defaultBaseUrl: typeof record.defaultBaseUrl === "string" ? record.defaultBaseUrl : "",
    ...(typeof record.docsUrl === "string" ? { docsUrl: record.docsUrl } : {}),
    isActive: record.isActive === true,
    ...(record.keyedCredentials === true ? { keyedCredentials: true } : {}),
    ...(record.signIn === "chatgpt-plan" ? { signIn: "chatgpt-plan" as const } : {}),
    ...(Array.isArray(record.baseUrlChoices)
      ? { baseUrlChoices: record.baseUrlChoices.flatMap(readBaseUrlChoice) }
      : {})
  };
}

function readBaseUrlChoice(value: unknown): Array<{ label: string; baseUrl: string }> {
  if (typeof value !== "object" || value === null) return [];
  const { label, baseUrl } = value as Record<string, unknown>;
  return typeof label === "string" && typeof baseUrl === "string" ? [{ label, baseUrl }] : [];
}

/** Settings key of a catalog provider's base URL override (`map:<settings map>:<provider id>`). */
export function keyedBaseUrlFieldKey(providerId: string): string {
  return `map:providerBaseUrls:${providerId}`;
}

/** Swift `CustomProviderSlot.nextExtraDisplayName` — extras start at "Custom 2". */
export function nextExtraDisplayName(slots: Array<Record<string, unknown>>): string {
  const extras = slots.filter(
    (slot) => String(slot.id ?? "") !== LEGACY_CUSTOM_SLOT_ID && String(slot.id ?? "").length > 0
  );
  const taken = new Set(
    extras.map((slot) =>
      typeof slot.name === "string" && slot.name.trim().length > 0 ? slot.name.trim() : "Custom"
    )
  );
  let n = extras.length + 2;
  let candidate = `Custom ${n}`;
  while (taken.has(candidate)) {
    n += 1;
    candidate = `Custom ${n}`;
  }
  return candidate;
}

/** Non-secret settings field per provider id (Swift `providerFields`). */
export function urlFieldsFor(
  providerId: string,
  entry?: Pick<ProviderEntry, "keyedCredentials" | "defaultBaseUrl" | "signIn"> &
    Partial<Pick<ProviderEntry, "isLocal">>
): Array<{ label: string; key: string; placeholder: string }> {
  if (entry?.signIn) return [];
  if (entry?.keyedCredentials) {
    return [
      {
        // A local server's address is its main setting; a hosted one has an official default.
        label: uiText(
          entry.isLocal ? "providers.fields.baseUrl" : "providers.fields.baseUrlOptional"
        ),
        key: keyedBaseUrlFieldKey(providerId),
        placeholder: entry.defaultBaseUrl
      }
    ];
  }
  switch (providerId) {
    case "lmstudio":
      return [
        {
          label: uiText("providers.fields.baseUrl"),
          key: "lmStudioBaseUrl",
          placeholder: "http://localhost:1234/v1"
        }
      ];
    case "ollama":
      return [
        {
          label: uiText("providers.fields.baseUrl"),
          key: "ollamaBaseUrl",
          placeholder: "http://localhost:11434/v1"
        }
      ];
    case "anthropic":
      return [
        {
          label: uiText("providers.fields.baseUrlOptional"),
          key: "anthropicBaseUrl",
          placeholder: "https://api.anthropic.com"
        }
      ];
    case "openrouter":
      return [
        {
          label: uiText("providers.fields.baseUrlOptional"),
          key: "openRouterBaseUrl",
          placeholder: "https://openrouter.ai/api/v1"
        },
        {
          // Set: requests go only to these hosts, in this order, with no fallback.
          label: uiText("providers.fields.providerOrder"),
          key: "openRouterProviderOrder",
          placeholder: "anthropic, google-vertex"
        }
      ];
    case "azure":
      return [
        {
          label: uiText("providers.fields.endpoint"),
          key: "azureEndpoint",
          placeholder: "https://YOUR-RESOURCE.openai.azure.com"
        },
        {
          label: uiText("providers.fields.deployments"),
          key: "azureDeployments",
          placeholder: "gpt-4o-mini, my-coder=gpt-5.4"
        }
      ];
    case "custom":
      return [
        {
          label: uiText("providers.fields.baseUrl"),
          key: `slot:custom:baseUrl`,
          placeholder: "https://your-endpoint/v1"
        }
      ];
    default:
      // Extra custom slots (`custom:<id>`): fields bind into
      // settings.customProviders (Swift `AddCustomProviderButton` slots).
      return providerId.startsWith("custom:")
        ? [
            {
              label: uiText("providers.fields.baseUrl"),
              key: `slot:${providerId}:baseUrl`,
              placeholder: "https://your-endpoint/v1"
            }
          ]
        : [];
  }
}

/** Which providers get an API-key row (Swift `requiresApiKey` + custom). */
export function secretLabelFor(
  providerId: string,
  entry?: Pick<ProviderEntry, "keyedCredentials" | "signIn"> &
    Partial<Pick<ProviderEntry, "isLocal">>
): string | null {
  if (entry?.signIn) return null;
  // A local server (llama-server `--api-key`, LM Studio auth, a reverse proxy) may or may not demand one.
  if (entry?.isLocal) return uiText("providers.fields.apiKeyOptional");
  if (entry?.keyedCredentials) return uiText("providers.fields.apiKey");
  switch (providerId) {
    case "lmstudio":
    case "ollama":
    case "llamacpp":
      return uiText("providers.fields.apiKeyOptional");
    case "anthropic":
      return uiText("providers.fields.apiKey");
    case "openai":
      return uiText("providers.fields.apiKey");
    case "azure":
      return uiText("providers.fields.apiKey");
    case "openrouter":
      return uiText("providers.fields.apiKey");
    case "gemini":
      return uiText("providers.fields.apiKey");
    case "deepseek":
      return uiText("providers.fields.apiKey");
    case "mistral":
      return uiText("providers.fields.apiKey");
    case "xai":
      return uiText("providers.fields.apiKey");
    case "groq":
      return uiText("providers.fields.apiKey");
    case "together":
      return uiText("providers.fields.apiKey");
    case "fireworks":
      return uiText("providers.fields.apiKey");
    case "custom":
      return uiText("providers.fields.apiKeyOptional");
    default:
      return providerId.startsWith("custom:") ? uiText("providers.fields.apiKeyOptional") : null;
  }
}
