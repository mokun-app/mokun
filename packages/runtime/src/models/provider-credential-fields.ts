/**
 * The credential and endpoint fields each provider's setup form shows, declared once so clients
 * render them instead of keeping a per-provider table. `setting` names a settings field,
 * `map:<settings map>:<provider id>` for a catalog provider's entry in a keyed map, or
 * `slot:<provider id>:<field>` for a field of a `customProviders[]` slot.
 * Clients localize `kind` and `notice` themselves; the runtime sends ids, not prose.
 */

import type { AppSettings } from "../settings/app-settings.js";
import type { ProviderMeta, ProviderType } from "./provider-types.js";

type SettingsFieldName = keyof AppSettings;

export type ProviderFieldKind = "apiKey" | "baseUrl" | "endpoint" | "deployments" | "providerOrder";

export interface ProviderCredentialField {
  kind: ProviderFieldKind;
  setting: SettingsFieldName | `map:${string}` | `slot:${string}`;
  placeholder: string;
  /** The field may stay empty. */
  optional?: true;
  /** The value is a secret (kept in the keychain, masked in the form). */
  secret?: true;
}

/** Explanatory note shown under a provider's fields. */
export type ProviderNoticeKind =
  "azure_deployment_names" | "openrouter_provider_order" | "opencodego_models";

export interface ProviderFieldLayout {
  fields: readonly ProviderCredentialField[];
  notice?: ProviderNoticeKind;
}

const apiKey = (
  setting: ProviderCredentialField["setting"],
  placeholder: string,
  optional?: true
): ProviderCredentialField => ({
  kind: "apiKey",
  setting,
  placeholder,
  secret: true,
  ...(optional ? { optional } : {})
});

/** The key a local server may demand (llama-server `--api-key`, LM Studio auth, a reverse proxy). */
const localApiKey = (id: ProviderType): ProviderCredentialField =>
  apiKey(`map:providerApiKeys:${id}`, "…", true);

const baseUrl = (
  setting: ProviderCredentialField["setting"],
  placeholder: string,
  optional?: true
): ProviderCredentialField => ({
  kind: "baseUrl",
  setting,
  placeholder,
  ...(optional ? { optional } : {})
});

/** An OpenAI-compatible endpoint (`custom` and each `custom:<id>` slot): its address, then an optional key. */
export function customEndpointFields(providerId: string): ProviderCredentialField[] {
  return [
    baseUrl(`slot:${providerId}:baseUrl`, "https://your-endpoint/v1"),
    apiKey(`slot:${providerId}:apiKey`, "…", true)
  ];
}

/** Providers with their own settings fields (everything else is a catalog provider or keyless). */
const OWN_FIELDS: Partial<Record<ProviderType, ProviderFieldLayout>> = {
  lmstudio: {
    fields: [baseUrl("lmStudioBaseUrl", "http://localhost:1234/v1"), localApiKey("lmstudio")]
  },
  ollama: {
    fields: [baseUrl("ollamaBaseUrl", "http://localhost:11434/v1"), localApiKey("ollama")]
  },
  anthropic: {
    fields: [
      apiKey("anthropicApiKey", "sk-ant-…"),
      baseUrl("anthropicBaseUrl", "https://api.anthropic.com", true)
    ]
  },
  openai: { fields: [apiKey("openAiApiKey", "sk-…")] },
  azure: {
    fields: [
      {
        kind: "endpoint",
        setting: "azureEndpoint",
        placeholder: "https://YOUR-RESOURCE.openai.azure.com"
      },
      apiKey("azureApiKey", "…"),
      {
        kind: "deployments",
        setting: "azureDeployments",
        placeholder: "gpt-4o-mini, my-coder=gpt-5.4"
      }
    ],
    notice: "azure_deployment_names"
  },
  openrouter: {
    fields: [
      apiKey("openRouterApiKey", "sk-or-…"),
      baseUrl("openRouterBaseUrl", "https://openrouter.ai/api/v1", true),
      {
        kind: "providerOrder",
        setting: "openRouterProviderOrder",
        placeholder: "anthropic, google-vertex",
        optional: true
      }
    ],
    notice: "openrouter_provider_order"
  },
  gemini: { fields: [apiKey("geminiApiKey", "AIza…")] },
  deepseek: { fields: [apiKey("deepSeekApiKey", "sk-…")] },
  mistral: { fields: [apiKey("mistralApiKey", "…")] },
  xai: { fields: [apiKey("xAiApiKey", "xai-…")] },
  groq: { fields: [apiKey("groqApiKey", "gsk_…")] },
  together: { fields: [apiKey("togetherApiKey", "…")] },
  fireworks: { fields: [apiKey("fireworksApiKey", "…")] },
  custom: { fields: customEndpointFields("custom") }
};

const KEYED_NOTICES: Partial<Record<ProviderType, ProviderNoticeKind>> = {
  opencodego: "opencodego_models"
};

/** The form layout of one registry row; empty for sign-in and own-engine rows. */
export function providerFieldLayout(meta: ProviderMeta): ProviderFieldLayout {
  if (meta.signIn || meta.ownEngine) return { fields: [] };
  if (meta.keyedCredentials) {
    const notice = KEYED_NOTICES[meta.id];
    // A local server's address is its main setting and its key is optional.
    return {
      fields: meta.isLocal
        ? [baseUrl(`map:providerBaseUrls:${meta.id}`, meta.defaultBaseUrl), localApiKey(meta.id)]
        : [
            apiKey(`map:providerApiKeys:${meta.id}`, "…"),
            baseUrl(`map:providerBaseUrls:${meta.id}`, meta.defaultBaseUrl, true)
          ],
      ...(notice ? { notice } : {})
    };
  }
  return OWN_FIELDS[meta.id] ?? { fields: [] };
}
