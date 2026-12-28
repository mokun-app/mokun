/**
 * The provider keys as every runtime of this user finds them, in
 * `<configDir>/provider-keys.json` (`utils/sealed-value-vault.ts`). A key a client hands to one
 * runtime is stored here, so a runtime no app started (`mokun`, `mokun exec`) has it too.
 *
 * Settings files keep the ids and blanks (`settings-redaction.ts`): those ids decide which stored
 * keys a runtime takes. A blank in a write never removes a key the writing runtime did not hold.
 */

import path from "node:path";

import type { OsSecretStore } from "../utils/os-secret-store.js";
import { createSealedValueVault, type SealedValueVault } from "../utils/sealed-value-vault.js";
import type { AppSettings } from "./app-settings.js";
import { PLACEHOLDER_PROVIDER_API_KEY } from "./default-settings.js";
import { listCustomProviderSlots } from "./provider-catalog-settings.js";
import {
  API_KEY_FIELDS,
  customSlotCredentialKey,
  keyedProviderCredentialKey
} from "./settings-redaction.js";

export const PROVIDER_KEYS_FILE = "provider-keys.json";

type Keys = Record<string, string>;

export function createProviderKeyVault(options: {
  configDir: string;
  store: OsSecretStore | null | (() => OsSecretStore | null);
}): SealedValueVault {
  return createSealedValueVault({
    file: path.join(options.configDir, PROVIDER_KEYS_FILE),
    label: "provider-keys",
    keyAccount: "provider-keys-data-key",
    store: options.store
  });
}

/** Every credential the settings have a place for, blank where they hold none. */
function credentialPlaces(settings: AppSettings): Keys {
  const places: Keys = {};
  for (const field of API_KEY_FIELDS) {
    const value = settings[field];
    places[field] = typeof value === "string" ? value.trim() : "";
  }
  for (const [id, key] of Object.entries(settings.providerApiKeys ?? {})) {
    places[keyedProviderCredentialKey(id)] = key.trim();
  }
  for (const slot of listCustomProviderSlots(settings)) {
    const name = customSlotCredentialKey(slot.id);
    const key = slot.apiKey?.trim() ?? "";
    places[name] = key === PLACEHOLDER_PROVIDER_API_KEY ? "" : key || (places[name] ?? "");
  }
  return places;
}

/** What a settings write means for the vault. */
export function providerKeyChanges(
  previous: AppSettings,
  next: AppSettings
): { put: Keys; remove: string[] } {
  const before = credentialPlaces(previous);
  const after = credentialPlaces(next);
  return {
    put: Object.fromEntries(
      Object.entries(after).filter(([name, key]) => key && key !== before[name])
    ),
    // Emptied by someone who saw the key, or its provider is gone.
    remove: Object.keys(before).filter((name) => !(name in after) || (before[name] && !after[name]))
  };
}

/** The settings with their blank credentials filled; the same object when nothing was filled. */
export function withStoredProviderKeys(settings: AppSettings, keys: Keys): AppSettings {
  const places = credentialPlaces(settings);
  const missing = (name: string): string => (places[name] ? "" : (keys[name] ?? ""));
  if (!Object.keys(places).some(missing)) return settings;
  const next: AppSettings = { ...settings };
  for (const field of API_KEY_FIELDS) {
    if (missing(field)) Object.assign(next, { [field]: missing(field) });
  }
  if (settings.providerApiKeys) {
    next.providerApiKeys = Object.fromEntries(
      Object.entries(settings.providerApiKeys).map(([id, key]) => [
        id,
        missing(keyedProviderCredentialKey(id)) || key
      ])
    );
  }
  if (settings.customProviders) {
    next.customProviders = listCustomProviderSlots(settings).map((slot) => {
      const key = missing(customSlotCredentialKey(slot.id));
      return key ? { ...slot, apiKey: key } : slot;
    });
  }
  return next;
}
