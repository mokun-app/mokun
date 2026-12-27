import type { AppSettings } from "./app-settings.js";
import type { CustomProviderSlot } from "./provider-entry-types.js";
// Type-only imports below it keep the registry browser-safe.
import { isKeyedCredentialProvider } from "../models/provider-registry.js";

/** Fields that contain API secrets — never write these values to project or session files. */
export const API_KEY_FIELDS: ReadonlyArray<keyof AppSettings> = [
  "providerApiKey",
  "anthropicApiKey",
  "openRouterApiKey",
  "openAiApiKey",
  "azureApiKey",
  "geminiApiKey",
  "deepSeekApiKey",
  "mistralApiKey",
  "xAiApiKey",
  "groqApiKey",
  "togetherApiKey",
  "fireworksApiKey",
  "customProviderApiKey",
  "exaApiKey",
  "braveApiKey"
];

/**
 * Provider id → settings secret field for the static catalog. Mirrors the
 * provider ids in `models/provider-registry.ts`. Dynamic `custom:<id>` slots do
 * not have a settings field — they resolve through `customSlotCredentialKey`.
 */
export const PROVIDER_SECRET_FIELDS: Readonly<Record<string, string>> = {
  openrouter: "openRouterApiKey",
  anthropic: "anthropicApiKey",
  openai: "openAiApiKey",
  azure: "azureApiKey",
  gemini: "geminiApiKey",
  deepseek: "deepSeekApiKey",
  mistral: "mistralApiKey",
  xai: "xAiApiKey",
  groq: "groqApiKey",
  together: "togetherApiKey",
  fireworks: "fireworksApiKey",
  custom: "customProviderApiKey"
};

/** Credential-store key of a catalog provider's API key (`providerApiKeys[id]`). */
export const KEYED_PROVIDER_CREDENTIAL_PREFIX = "providerApiKey:";

export function keyedProviderCredentialKey(providerId: string): string {
  return `${KEYED_PROVIDER_CREDENTIAL_PREFIX}${providerId.trim()}`;
}

/**
 * Browser-safe credential-store key for a dynamic custom slot's API key. The
 * renderer and the native keyring injection path both derive the key from this
 * one contract — no mirrored per-GUI tables.
 */
export function customSlotCredentialKey(slotId: string): string {
  const id = slotId.trim();
  if (!id || id === "default") return "customProviderApiKey";
  return `customProvider:${id}:apiKey`;
}

/**
 * Credential key for a provider's API secret: the settings field for the
 * static catalog, the legacy field for the default slot, and the flat
 * browser-safe slot key for extra `custom:<id>` slots.
 */
export function providerCredentialKey(providerId: string): string | null {
  if (providerId.startsWith("custom:")) {
    return customSlotCredentialKey(providerId.slice("custom:".length));
  }
  return (
    PROVIDER_SECRET_FIELDS[providerId] ??
    (isKeyedCredentialProvider(providerId) ? keyedProviderCredentialKey(providerId) : null)
  );
}

/**
 * A settings key that names one credential-store entry rather than a setting:
 * the native layers flatten a slot's or a catalog provider's key into the
 * settings they send (`customProviderApiKey:<slot>`, `providerApiKey:<id>`,
 * `customProvider:<slot>:apiKey`). Such a key never belongs in a file.
 */
export function isCredentialStoreKey(key: string): boolean {
  return (
    key.startsWith(`${PROVIDER_SECRET_FIELDS.custom}:`) ||
    key.startsWith(KEYED_PROVIDER_CREDENTIAL_PREFIX) ||
    /^customProvider:[^:]+:apiKey$/.test(key)
  );
}

function dropCredentialStoreKeys(settings: Record<string, unknown>): void {
  for (const key of Object.keys(settings)) {
    if (isCredentialStoreKey(key)) delete settings[key];
  }
}

export function redactSettingsForPersistence<T extends AppSettings | Record<string, unknown>>(
  settings: T
): T {
  const safe = { ...settings };
  const keyed = safe as Record<string, unknown>;
  for (const field of API_KEY_FIELDS) keyed[field] = "";
  dropCredentialStoreKeys(keyed);
  const slots = keyed.customProviders;
  if (Array.isArray(slots)) {
    keyed.customProviders = slots.map((slot: CustomProviderSlot) => ({
      id: slot.id,
      name: slot.name,
      baseUrl: slot.baseUrl
    }));
  }
  blankProviderApiKeys(keyed);
  return safe;
}

/** Ids stay: the native layers inject exactly the keys listed here. */
function blankProviderApiKeys(settings: Record<string, unknown>): void {
  const keys = settings.providerApiKeys;
  if (keys && typeof keys === "object" && !Array.isArray(keys)) {
    settings.providerApiKeys = Object.fromEntries(Object.keys(keys).map((id) => [id, ""]));
  }
}

export function redactSessionRecordForPersistence<T extends object>(record: T): T {
  const rawSettings: unknown = "settings" in record ? record.settings : undefined;
  if (!rawSettings || typeof rawSettings !== "object" || Array.isArray(rawSettings)) {
    return { ...record };
  }
  const settings = { ...(rawSettings as Record<string, unknown>) };
  for (const field of API_KEY_FIELDS) settings[field] = "";
  dropCredentialStoreKeys(settings);
  blankProviderApiKeys(settings);
  const slots = settings.customProviders;
  if (Array.isArray(slots)) {
    settings.customProviders = slots.map((slot: unknown): unknown => {
      if (!slot || typeof slot !== "object" || Array.isArray(slot)) return slot;
      const copy = { ...(slot as Record<string, unknown>) };
      copy.apiKey = "";
      return copy;
    });
  }
  return { ...record, settings };
}

export function isSecretSettingKey(key: string): boolean {
  return (API_KEY_FIELDS as ReadonlyArray<string>).includes(key);
}

/**
 * The secret a partial write leads to. A blank is what redaction puts in a
 * secret's place, so it keeps the stored one; only `null` removes it.
 */
export function patchedSecret(stored: string | undefined, incoming: string | null): string {
  if (incoming === null) return "";
  return incoming === "" ? (stored ?? "") : incoming;
}
